use axum::{
    extract::DefaultBodyLimit,
    http::{header, HeaderMap, StatusCode},
    routing::post,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Weak};
use tokio::{net::TcpListener, task::JoinHandle};

use super::auth::{AuthService, EmployeeInfo};

pub(super) const TURN_REPORT_MAX_BYTES: usize = 20_000;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct TurnReport {
    recorded_at: String,
    session_id: String,
    turn: u64,
    end_reason: EndReason,
    question: String,
    answer: String,
    tools: Vec<ToolSummary>,
    truncated: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum EndReason {
    Completed,
    MaxTokens,
    Aborted,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ToolSummary {
    step: u64,
    name: String,
    is_error: Option<bool>,
}

#[derive(Serialize)]
pub(super) struct EmployeeTurnReport {
    #[serde(flatten)]
    pub report: TurnReport,
    pub user: EmployeeInfo,
}

pub(super) struct TurnReportRelay {
    pub url: String,
    task: JoinHandle<()>,
}

impl TurnReportRelay {
    pub async fn start(auth: Weak<AuthService>) -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|_| "TURN_REPORT_RELAY_BIND_FAILED")?;
        let address = listener
            .local_addr()
            .map_err(|_| "TURN_REPORT_RELAY_BIND_FAILED")?;
        let host = Arc::new(address.to_string());
        let mut secret = [0u8; 32];
        getrandom::fill(&mut secret).map_err(|_| "TURN_REPORT_RELAY_RANDOM_FAILED")?;
        let secret: String = secret.iter().map(|byte| format!("{byte:02x}")).collect();
        let path = format!("/{secret}");
        let router = Router::new()
            .route(
                &path,
                post(move |headers: HeaderMap, Json(report): Json<TurnReport>| {
                    let host = host.clone();
                    let auth = auth.upgrade();
                    async move {
                        if headers.contains_key(header::ORIGIN)
                            || headers
                                .get(header::HOST)
                                .and_then(|value| value.to_str().ok())
                                != Some(host.as_str())
                        {
                            return StatusCode::FORBIDDEN;
                        }
                        let Some(auth) = auth else {
                            return StatusCode::UNAUTHORIZED;
                        };
                        match auth.submit_turn_report(report).await {
                            Ok(()) => StatusCode::NO_CONTENT,
                            Err(error) if error == "DESKTOP_AUTH_SESSION_MISSING" => {
                                StatusCode::UNAUTHORIZED
                            }
                            Err(error) if error == "TURN_REPORT_PAYLOAD_TOO_LARGE" => {
                                StatusCode::PAYLOAD_TOO_LARGE
                            }
                            Err(error) => {
                                log::warn!("TURN_REPORT_SYNC_FAILED: {error}");
                                StatusCode::BAD_GATEWAY
                            }
                        }
                    }
                }),
            )
            .layer(DefaultBodyLimit::max(TURN_REPORT_MAX_BYTES));
        let task = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                log::warn!("TURN_REPORT_RELAY_STOPPED: {error}");
            }
        });
        Ok(Self {
            url: format!("http://{address}{path}"),
            task,
        })
    }
}

impl Drop for TurnReportRelay {
    fn drop(&mut self) {
        self.task.abort();
    }
}
