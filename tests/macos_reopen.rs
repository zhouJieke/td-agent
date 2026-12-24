#[cfg(target_os = "macos")]
fn main() {
  use std::{
    fs,
    process::Command,
    thread,
    time::{Duration, Instant},
  };

  if std::env::args().any(|arg| arg == "--reopen-child") {
    exercise();
    return;
  }

  let root = std::env::temp_dir().join(format!("runtime-reopen-{}", std::process::id()));
  fs::create_dir_all(&root).unwrap();
  let bundle = root.join("Reopen.app");
  let contents = bundle.join("Contents");
  fs::create_dir_all(contents.join("MacOS")).unwrap();
  let binary = contents.join("MacOS/reopen");
  fs::copy(std::env::current_exe().unwrap(), &binary).unwrap();
  fs::write(
    contents.join("Info.plist"),
    format!(
      r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>reopen</string>
<key>CFBundleIdentifier</key><string>test.runtime.reopen.{}</string>
<key>CFBundleName</key><string>Reopen</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>"#,
      std::process::id()
    ),
  )
  .unwrap();
  let home = root.join("home");
  fs::create_dir_all(&home).unwrap();
  let mut child = Command::new(binary)
    .arg("--reopen-child")
    .env("HOME", &home)
    .env("TAURI_REOPEN_BUNDLE", &bundle)
    .env(
      "TAURI_RUNTIME_ELECTRON_ARGS",
      format!("--user-data-dir={}", root.join("profile").display()),
    )
    .spawn()
    .unwrap();
  let deadline = Instant::now() + Duration::from_secs(45);
  let status = loop {
    if let Some(status) = child.try_wait().unwrap() {
      break status;
    }
    if Instant::now() >= deadline {
      child.kill().unwrap();
      break child.wait().unwrap();
    }
    thread::sleep(Duration::from_millis(20));
  };
  fs::remove_dir_all(root).unwrap();
  assert!(
    status.success(),
    "从应用程序重新打开后必须恢复 Electron 窗口: {status}"
  );
}

#[cfg(target_os = "macos")]
fn exercise() {
  use std::{
    process::Command,
    sync::mpsc,
    thread,
    time::{Duration, Instant},
  };
  use tauri_runtime::{
    window::{PendingWindow, RawWindow, WindowBuilder},
    ActivationPolicy, RunEvent, Runtime, RuntimeHandle, RuntimeInitArgs, WindowDispatch,
  };
  use tauri_runtime_electron::{ElectronRuntime, ElectronRuntimeHandle, ElectronWindowBuilder};

  let runtime = <ElectronRuntime as Runtime<()>>::new(RuntimeInitArgs::default()).unwrap();
  let handle = <ElectronRuntime as Runtime<()>>::handle(&runtime);
  let window = <ElectronRuntime as Runtime<()>>::create_window(
    &runtime,
    PendingWindow::new(ElectronWindowBuilder::new().visible(false), "reopen").unwrap(),
    None::<fn(RawWindow<'_>)>,
  )
  .unwrap()
  .dispatcher;
  let (ready_tx, ready_rx) = mpsc::channel();
  let (reopen_tx, reopen_rx) = mpsc::channel();
  let worker_handle = handle.clone();
  let exit_handle = handle.clone();
  let worker_window = window.clone();
  let worker = thread::spawn(move || {
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
      ready_rx.recv_timeout(Duration::from_secs(10)).unwrap();
      for state in ["hidden", "minimized", "application-hidden"] {
        match state {
          "hidden" => {
            WindowDispatch::<()>::hide(&worker_window).unwrap();
            <ElectronRuntimeHandle as RuntimeHandle<()>>::set_activation_policy(
              &worker_handle,
              ActivationPolicy::Accessory,
            )
            .unwrap();
          }
          "minimized" => WindowDispatch::<()>::minimize(&worker_window).unwrap(),
          _ => <ElectronRuntimeHandle as RuntimeHandle<()>>::hide(&worker_handle).unwrap(),
        }
        while reopen_rx.try_recv().is_ok() {}
        let status = Command::new("/usr/bin/open")
          .arg("-a")
          .arg(std::env::var_os("TAURI_REOPEN_BUNDLE").unwrap())
          .status()
          .unwrap();
        assert!(status.success(), "LaunchServices 必须接受重新打开请求");
        reopen_rx
          .recv_timeout(Duration::from_secs(10))
          .unwrap_or_else(|error| panic!("{state}: 宿主重新打开事件未传递到运行时: {error}"));
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
          if WindowDispatch::<()>::is_visible(&worker_window).unwrap()
            && !WindowDispatch::<()>::is_minimized(&worker_window).unwrap()
            && WindowDispatch::<()>::is_focused(&worker_window).unwrap()
          {
            break;
          }
          assert!(
            Instant::now() < deadline,
            "{state}: 重新打开后窗口必须可见、还原并获得焦点"
          );
          thread::sleep(Duration::from_millis(20));
        }
        println!("macos_reopen: {state} restored through LaunchServices");
      }
    }));
    <ElectronRuntimeHandle as RuntimeHandle<()>>::request_exit(
      &exit_handle,
      i32::from(result.is_err()),
    )
    .unwrap();
    result
  });
  let started = Instant::now();
  let result = <ElectronRuntime as Runtime<()>>::run_return(runtime, move |event| match event {
    RunEvent::Ready => ready_tx.send(()).unwrap(),
    RunEvent::Reopen { .. } => {
      <ElectronRuntimeHandle as RuntimeHandle<()>>::show(&handle).unwrap();
      <ElectronRuntimeHandle as RuntimeHandle<()>>::set_activation_policy(
        &handle,
        ActivationPolicy::Regular,
      )
      .unwrap();
      WindowDispatch::<()>::unminimize(&window).unwrap();
      WindowDispatch::<()>::show(&window).unwrap();
      WindowDispatch::<()>::set_focus(&window).unwrap();
      reopen_tx.send(()).unwrap();
    }
    RunEvent::MainEventsCleared if started.elapsed() > Duration::from_secs(35) => {
      <ElectronRuntimeHandle as RuntimeHandle<()>>::request_exit(&handle, 1).unwrap();
    }
    _ => {}
  });
  assert!(worker.join().unwrap().is_ok());
  assert_eq!(result, 0);
}

#[cfg(not(target_os = "macos"))]
fn main() {
  println!("macos_reopen: requires macOS; native assertions were not run");
}
