use std::cell::{Cell, OnceCell};

use objc2::{
  define_class, msg_send,
  rc::{autoreleasepool, Retained},
  runtime::ProtocolObject,
  DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::{
  NSApplication, NSApplicationActivationPolicy, NSApplicationDelegate, NSEventMask,
};
use objc2_foundation::{NSDate, NSDefaultRunLoopMode, NSObject, NSObjectProtocol};

define_class!(
  #[unsafe(super = NSObject)]
  #[thread_kind = MainThreadOnly]
  #[ivars = Cell<bool>]
  struct HostDelegate;

  unsafe impl NSObjectProtocol for HostDelegate {}

  unsafe impl NSApplicationDelegate for HostDelegate {
    #[unsafe(method(applicationShouldHandleReopen:hasVisibleWindows:))]
    fn should_handle_reopen(&self, _app: &NSApplication, _has_visible_windows: bool) -> bool {
      self.ivars().set(true);
      false
    }
  }
);

thread_local! {
  static DELEGATE: OnceCell<Retained<HostDelegate>> = const { OnceCell::new() };
}

pub(crate) fn take_reopen() -> bool {
  DELEGATE.with(|delegate| {
    delegate
      .get()
      .is_some_and(|delegate| delegate.ivars().replace(false))
  })
}

pub(crate) fn init() {
  let Some(mtm) = MainThreadMarker::new() else {
    assert!(cfg!(test), "macOS native UI must run on the main thread");
    return;
  };
  DELEGATE.with(|slot| {
    slot.get_or_init(|| {
      autoreleasepool(|_| {
        let app = NSApplication::sharedApplication(mtm);
        let delegate = HostDelegate::alloc(mtm).set_ivars(Cell::new(false));
        let delegate: Retained<HostDelegate> = unsafe { msg_send![super(delegate), init] };
        app.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        let _ = app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
        assert_eq!(
          app.activationPolicy(),
          NSApplicationActivationPolicy::Accessory,
          "macOS host must remain an accessory application"
        );
        app.finishLaunching();
        delegate
      })
    });
  });
}

pub(crate) fn pump() {
  let Some(mtm) = MainThreadMarker::new() else {
    assert!(cfg!(test), "macOS native UI must run on the main thread");
    return;
  };
  autoreleasepool(|_| {
    let app = NSApplication::sharedApplication(mtm);
    let deadline = NSDate::distantPast();
    while let Some(event) = app.nextEventMatchingMask_untilDate_inMode_dequeue(
      NSEventMask::Any,
      Some(&deadline),
      unsafe { NSDefaultRunLoopMode },
      true,
    ) {
      app.sendEvent(&event);
    }
    app.updateWindows();
  });
}
