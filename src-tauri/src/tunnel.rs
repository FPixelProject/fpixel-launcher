use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, Mutex};
use tokio::task::JoinHandle;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

pub const FRAME_OPEN: u8 = 0x01;
pub const FRAME_DATA: u8 = 0x02;
pub const FRAME_CLOSE: u8 = 0x03;

pub fn encode_tunnel_frame(frame_type: u8, conn_id: u32, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(5 + payload.len());
    out.push(frame_type);
    out.extend_from_slice(&conn_id.to_be_bytes());
    out.extend_from_slice(payload);
    out
}

pub fn decode_tunnel_frame(data: &[u8]) -> Option<(u8, u32, &[u8])> {
    if data.len() < 5 {
        return None;
    }
    let frame_type = data[0];
    let conn_id = u32::from_be_bytes([data[1], data[2], data[3], data[4]]);
    Some((frame_type, conn_id, &data[5..]))
}

pub fn build_tunnel_ws_url(engine_ws_url: &str, world_id: &str, access_token: &str) -> String {
    let trimmed = engine_ws_url.trim().trim_end_matches('/');
    let base = if trimmed.ends_with("/ws/tunnel") {
        trimmed.to_string()
    } else if trimmed.ends_with("/ws") {
        format!("{trimmed}/tunnel")
    } else {
        format!("{trimmed}/ws/tunnel")
    };
    format!(
        "{base}?world_id={}&token={}",
        percent_encode_component(world_id.trim()),
        percent_encode_component(access_token.trim())
    )
}

fn percent_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[derive(Debug, Deserialize)]
struct TunnelReadyMessage {
    #[serde(rename = "type")]
    msg_type: String,
    relay_host: String,
    relay_port: u16,
    #[serde(default)]
    velocity_forwarding_secret: String,
}

struct ActiveTunnelHandle {
    task: JoinHandle<()>,
    local_port: Arc<AtomicU16>,
}

#[derive(Default)]
pub struct TunnelState {
    inner: Mutex<HashMap<String, ActiveTunnelHandle>>,
}

#[derive(Debug, Clone)]
pub struct OpenedTunnel {
    pub relay_host: String,
    pub relay_port: u16,
    pub velocity_forwarding_secret: String,
    local_port: Arc<AtomicU16>,
}

impl OpenedTunnel {
    pub fn set_local_port(&self, port: u16) {
        self.local_port.store(port, Ordering::Relaxed);
    }
}

pub async fn open_singleplayer_tunnel(
    state: &TunnelState,
    engine_ws_url: &str,
    access_token: &str,
    world_id: &str,
) -> Result<OpenedTunnel, String> {
    close_singleplayer_tunnel(state, world_id).await;

    let url = build_tunnel_ws_url(engine_ws_url, world_id, access_token);
    let (ws_stream, _) = tokio::time::timeout(
        tokio::time::Duration::from_secs(6),
        connect_async(&url),
    )
    .await
    .map_err(|_| "Timed out connecting to tunnel relay".to_string())?
    .map_err(|e| format!("Failed connecting to tunnel relay: {e}"))?;

    let (mut ws_write, mut ws_read) = ws_stream.split();

    let ready_msg = tokio::time::timeout(tokio::time::Duration::from_secs(6), ws_read.next())
        .await
        .map_err(|_| "Timed out waiting for tunnel_ready".to_string())?
        .ok_or_else(|| "Tunnel relay closed before ready".to_string())?
        .map_err(|e| format!("Tunnel handshake error: {e}"))?;

    let ready_text = match ready_msg {
        Message::Text(txt) => txt.to_string(),
        other => return Err(format!("Unexpected tunnel handshake frame: {other:?}")),
    };
    let ready: TunnelReadyMessage = serde_json::from_str(&ready_text)
        .map_err(|e| format!("Invalid tunnel_ready payload: {e}"))?;
    if ready.msg_type != "tunnel_ready" {
        return Err(format!("Unexpected tunnel message type: {}", ready.msg_type));
    }

    let local_port = Arc::new(AtomicU16::new(0));
    let task_port = Arc::clone(&local_port);

    let task = tokio::spawn(async move {
        let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Message>();
        let writer_task = tokio::spawn(async move {
            while let Some(msg) = out_rx.recv().await {
                if ws_write.send(msg).await.is_err() {
                    break;
                }
            }
            let _ = ws_write.close().await;
        });

        let ping_tx = out_tx.clone();
        let ping_task = tokio::spawn(async move {
            let mut ticker = tokio::time::interval(tokio::time::Duration::from_secs(25));
            ticker.tick().await;
            loop {
                ticker.tick().await;
                if ping_tx.send(Message::Ping(vec![].into())).is_err() {
                    break;
                }
            }
        });

        let mut conns: HashMap<u32, mpsc::UnboundedSender<Vec<u8>>> = HashMap::new();

        while let Some(Ok(msg)) = ws_read.next().await {
            match msg {
                Message::Binary(bin) => {
                    let Some((frame_type, conn_id, payload)) = decode_tunnel_frame(&bin) else {
                        continue;
                    };
                    match frame_type {
                        FRAME_OPEN => {
                            let port = task_port.load(Ordering::Relaxed);
                            if port == 0 {
                                let _ = out_tx.send(Message::Binary(
                                    encode_tunnel_frame(FRAME_CLOSE, conn_id, &[]).into(),
                                ));
                                continue;
                            }
                            let (data_tx, mut data_rx) = mpsc::unbounded_channel::<Vec<u8>>();
                            conns.insert(conn_id, data_tx);
                            let out_tx_clone = out_tx.clone();
                            tokio::spawn(async move {
                                let Ok(stream) =
                                    TcpStream::connect(("127.0.0.1", port)).await
                                else {
                                    let _ = out_tx_clone.send(Message::Binary(
                                        encode_tunnel_frame(FRAME_CLOSE, conn_id, &[]).into(),
                                    ));
                                    return;
                                };
                                let (mut tcp_read, mut tcp_write) = stream.into_split();

                                let write_loop = tokio::spawn(async move {
                                    while let Some(bytes) = data_rx.recv().await {
                                        if tcp_write.write_all(&bytes).await.is_err() {
                                            break;
                                        }
                                    }
                                    let _ = tcp_write.shutdown().await;
                                });

                                let mut buf = [0u8; 8192];
                                loop {
                                    match tcp_read.read(&mut buf).await {
                                        Ok(0) | Err(_) => break,
                                        Ok(n) => {
                                            if out_tx_clone
                                                .send(Message::Binary(
                                                    encode_tunnel_frame(
                                                        FRAME_DATA,
                                                        conn_id,
                                                        &buf[..n],
                                                    )
                                                    .into(),
                                                ))
                                                .is_err()
                                            {
                                                break;
                                            }
                                        }
                                    }
                                }
                                write_loop.abort();
                                let _ = out_tx_clone.send(Message::Binary(
                                    encode_tunnel_frame(FRAME_CLOSE, conn_id, &[]).into(),
                                ));
                            });
                        }
                        FRAME_DATA => {
                            if let Some(tx) = conns.get(&conn_id) {
                                let _ = tx.send(payload.to_vec());
                            }
                        }
                        FRAME_CLOSE => {
                            conns.remove(&conn_id);
                        }
                        _ => {}
                    }
                }
                Message::Ping(payload) => {
                    let _ = out_tx.send(Message::Pong(payload));
                }
                Message::Close(_) => break,
                _ => {}
            }
        }

        conns.clear();
        ping_task.abort();
        writer_task.abort();
    });

    state.inner.lock().await.insert(
        world_id.trim().to_string(),
        ActiveTunnelHandle {
            task,
            local_port: Arc::clone(&local_port),
        },
    );

    Ok(OpenedTunnel {
        relay_host: ready.relay_host,
        relay_port: ready.relay_port,
        velocity_forwarding_secret: ready.velocity_forwarding_secret,
        local_port,
    })
}

pub async fn close_singleplayer_tunnel(state: &TunnelState, world_id: &str) {
    if let Some(handle) = state.inner.lock().await.remove(world_id.trim()) {
        handle.local_port.store(0, Ordering::Relaxed);
        handle.task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_and_decodes_tunnel_frames() {
        let payload = b"hello proxy";
        let frame = encode_tunnel_frame(FRAME_DATA, 99, payload);
        let (ft, cid, body) = decode_tunnel_frame(&frame).expect("valid frame");
        assert_eq!(ft, FRAME_DATA);
        assert_eq!(cid, 99);
        assert_eq!(body, payload);
        assert!(decode_tunnel_frame(&[1, 2]).is_none());
    }

    #[test]
    fn builds_tunnel_ws_url_variants() {
        assert_eq!(
            build_tunnel_ws_url("ws://fpixel.nl:3001/ws", "abc-123", "tok.en+1"),
            "ws://fpixel.nl:3001/ws/tunnel?world_id=abc-123&token=tok.en%2B1"
        );
        assert_eq!(
            build_tunnel_ws_url("wss://fpixel.nl:3001/", "abc-123", "jwt"),
            "wss://fpixel.nl:3001/ws/tunnel?world_id=abc-123&token=jwt"
        );
    }
}
