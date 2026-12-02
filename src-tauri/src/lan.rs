//! LAN games and the bridge to the internet lobby, the same on macOS and Windows.
//!
//! Every running app opens one small server on the local network (TCP, first free port of
//! 47810-47819) and says on UDP 47809 who it is and which games it hosts. That server speaks the
//! lobby protocol of `lobby/src/index.js` (welcome, join, to/from, meta, lock, kick, bye), so a
//! LAN game uses the same `NetSession` as an internet one, with no internet needed: the host's
//! app is the lobby, and relays the messages when a direct WebRTC link can't be made.
//!
//! The same server also passes the page's internet lobby traffic on (`/cloud/...`). The lobby
//! only lets known pages in, and the macOS page has `swr://localhost` as its origin where
//! Windows has `http://swr.localhost`: through the bridge both arrive the same way.

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::hash::{BuildHasher, Hasher};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;

const LOBBY_HOST: &str = "lobby.playeaw.com";
/// the origin the Windows app's page has, which the lobby knows
const ORIGIN: &str = "http://swr.localhost";
/// the app's own pages: the macOS one, the Windows one, and a dev page
const PAGES: [&str; 3] = ["swr://localhost", "http://swr.localhost", "tauri://localhost"];
const FIRST_PORT: u16 = 47810;
const BEACON_PORT: u16 = 47809;
const BEACON_EVERY: Duration = Duration::from_millis(1000);
const PEER_TTL: Duration = Duration::from_secs(5);
const MAX_FRAME: usize = 64 * 1024;
const MAX_PEERS: usize = 16;
const AWAY_GRACE: Duration = Duration::from_secs(45);
const STALE: Duration = Duration::from_secs(150);
const NAME_LEN: usize = 32;
const CHAT_LEN: usize = 200;

type Tx = UnboundedSender<Message>;

struct Member {
    name: String,
    tx: Tx,
    conn: u64,
}

struct Room {
    members: HashMap<u32, Member>,
    tokens: HashMap<u32, String>,
    away: HashMap<u32, Instant>,
    next: u32,
    locked: bool,
    meta: Option<Value>,
    created: Instant,
}

struct Peer {
    name: String,
    platform: String,
    version: String,
    addr: IpAddr,
    port: u16,
    games: Vec<Value>,
    seen: Instant,
}

#[derive(Default)]
struct State {
    rooms: HashMap<String, Room>,
    peers: HashMap<String, Peer>,
    name: String,
    version: String,
    hall: Vec<(u64, Tx)>,
    chat: VecDeque<Value>,
    heard: VecDeque<String>,
}

static STATE: OnceLock<Mutex<State>> = OnceLock::new();
static PORT: AtomicU16 = AtomicU16::new(0);
static CONN: AtomicU64 = AtomicU64::new(1);
static BEACON: OnceLock<String> = OnceLock::new();

fn state() -> MutexGuard<'static, State> {
    let m = STATE.get_or_init(Default::default);
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn random_hex() -> String {
    let a = std::collections::hash_map::RandomState::new().build_hasher().finish();
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u64(a ^ CONN.fetch_add(1, Ordering::Relaxed));
    format!("{a:016x}{:016x}", h.finish())
}

fn me() -> &'static str {
    BEACON.get_or_init(random_hex)
}

fn clean(s: &str, n: usize) -> String {
    s.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(n).collect()
}

fn clean_name(s: Option<&String>) -> String {
    let n = clean(s.map(String::as_str).unwrap_or(""), NAME_LEN);
    if n.is_empty() { "Player".into() } else { n }
}

fn text(v: &Value) -> Message {
    Message::Text(v.to_string())
}

fn close(code: u16, why: &str) -> Message {
    Message::Close(Some(CloseFrame { code: CloseCode::from(code), reason: why.to_string().into() }))
}

/// the IPv4 addresses this machine has on its networks, for the LAN screen and the broadcasts
fn interfaces() -> Vec<(Ipv4Addr, Option<Ipv4Addr>, String)> {
    let mut out = vec![];
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        if i.is_loopback() {
            continue;
        }
        if let if_addrs::IfAddr::V4(v4) = &i.addr {
            if v4.ip.is_link_local() {
                continue;
            }
            out.push((v4.ip, v4.broadcast, i.name.clone()));
        }
    }
    out
}

pub fn port() -> u16 {
    PORT.load(Ordering::Relaxed)
}

/// starts the LAN server and the beacon; the app's version goes in every beacon
pub fn start(version: String) {
    state().version = version;
    tauri::async_runtime::spawn(serve());
    tauri::async_runtime::spawn(beacon());
}

/// what the LAN screen shows: this machine, the other apps on the network, and every open game
pub fn info() -> Value {
    let mut st = state();
    st.peers.retain(|_, p| p.seen.elapsed() < PEER_TTL);
    let port = port();
    let addrs: Vec<Value> = interfaces()
        .into_iter()
        .map(|(ip, _, name)| json!({ "ip": ip.to_string(), "name": name }))
        .collect();
    let mut games: Vec<Value> = own_games(&st)
        .into_iter()
        .map(|mut g| {
            g["addr"] = json!("127.0.0.1");
            g["port"] = json!(port);
            g["mine"] = json!(true);
            g["platform"] = json!(std::env::consts::OS);
            g
        })
        .collect();
    let mut peers = vec![];
    for p in st.peers.values() {
        peers.push(json!({
            "name": p.name, "addr": p.addr.to_string(), "port": p.port, "platform": p.platform,
            "version": p.version, "games": p.games.len(),
        }));
        for g in &p.games {
            let mut g = g.clone();
            g["addr"] = json!(p.addr.to_string());
            g["port"] = json!(p.port);
            g["platform"] = json!(p.platform);
            g["hostVersion"] = json!(p.version);
            games.push(g);
        }
    }
    json!({
        "ok": port != 0,
        "port": port,
        "beaconPort": BEACON_PORT,
        "name": st.name,
        "platform": std::env::consts::OS,
        "version": st.version,
        "addrs": addrs,
        "peers": peers,
        "games": games,
        "chat": st.chat,
    })
}

/// the games this app hosts, as the internet lobby lists them
fn own_games(st: &State) -> Vec<Value> {
    st.rooms
        .iter()
        .filter(|(_, r)| r.members.contains_key(&0) || r.away.contains_key(&0))
        .filter_map(|(id, r)| {
            let mut g = r.meta.clone()?;
            if !g.is_object() {
                return None;
            }
            g["id"] = json!(id);
            g["age"] = json!(r.created.elapsed().as_secs());
            Some(g)
        })
        .collect()
}

async fn serve() {
    let mut found = None;
    for p in FIRST_PORT..FIRST_PORT + 10 {
        if let Ok(l) = TcpListener::bind((Ipv4Addr::UNSPECIFIED, p)).await {
            found = Some((l, p));
            break;
        }
    }
    let Some((listener, p)) = found else {
        eprintln!("lan: no free port from {FIRST_PORT}");
        return;
    };
    PORT.store(p, Ordering::Relaxed);
    eprintln!("lan: listening on port {p}");
    loop {
        match listener.accept().await {
            Ok((s, addr)) => {
                let _ = s.set_nodelay(true);
                tokio::spawn(connection(s, addr));
            }
            Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
        }
    }
}

struct Head {
    method: String,
    path: String,
    query: HashMap<String, String>,
    raw_query: String,
    headers: HashMap<String, String>,
    len: usize,
}

async fn read_head(s: &TcpStream) -> Option<Head> {
    let mut buf = vec![0u8; 8192];
    let started = Instant::now();
    loop {
        let n = timeout(Duration::from_secs(5), s.peek(&mut buf)).await.ok()?.ok()?;
        if n == 0 {
            return None;
        }
        if let Some(end) = buf[..n].windows(4).position(|w| w == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&buf[..end]).to_string();
            let mut lines = head.split("\r\n");
            let mut first = lines.next()?.split(' ');
            let method = first.next()?.to_string();
            let target = first.next()?.to_string();
            let (path, raw_query) = target.split_once('?').unwrap_or((&target, ""));
            let query = raw_query
                .split('&')
                .filter_map(|kv| {
                    let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
                    let d = |x: &str| percent_encoding::percent_decode_str(&x.replace('+', " ")).decode_utf8_lossy().into_owned();
                    (!k.is_empty()).then(|| (d(k), d(v)))
                })
                .collect();
            let headers = lines
                .filter_map(|l| l.split_once(':'))
                .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
                .collect();
            return Some(Head { method, path: path.to_string(), query, raw_query: raw_query.to_string(), headers, len: end + 4 });
        }
        if n == buf.len() || started.elapsed() > Duration::from_secs(5) {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

fn loopback(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_loopback(),
        IpAddr::V6(v) => v.is_loopback() || v.to_ipv4_mapped().is_some_and(|v| v.is_loopback()),
    }
}

async fn connection(mut s: TcpStream, addr: SocketAddr) {
    let Some(h) = read_head(&s).await else { return };
    // only the app's own pages, or a tool with no page at all: a website open in a browser can't use it
    let origin = h.headers.get("origin").cloned();
    if origin.as_deref().is_some_and(|o| !PAGES.contains(&o)) {
        return respond(&mut s, h.len, 403, "{\"error\":\"origin not allowed\"}").await;
    }
    let local = loopback(addr.ip());
    let upgrade = h.headers.get("upgrade").is_some_and(|u| u.eq_ignore_ascii_case("websocket"));
    if upgrade {
        if let Some(id) = h.path.strip_prefix("/lobby/") {
            let ok = (6..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
            if ok {
                return room(s, id.to_string(), h.query).await;
            }
        } else if local && h.path.starts_with("/cloud/") {
            let rest = format!("{}{}", &h.path["/cloud".len()..], if h.raw_query.is_empty() { String::new() } else { format!("?{}", h.raw_query) });
            return cloud(s, rest).await;
        } else if local && h.path == "/hall" {
            return hall(s, h.query).await;
        }
        return respond(&mut s, h.len, 404, "{\"error\":\"not found\"}").await;
    }
    if h.method == "OPTIONS" {
        return respond(&mut s, h.len, 204, "").await;
    }
    match h.path.as_str() {
        "/lobbies" => {
            let body = Value::Array(own_games(&state())).to_string();
            respond(&mut s, h.len, 200, &body).await
        }
        "/info" if local => {
            let body = info().to_string();
            respond(&mut s, h.len, 200, &body).await
        }
        // another machine checking that this one runs the app, for joining by address
        "/info" | "/" => {
            let body = {
                let st = state();
                json!({ "app": "swr-lan", "name": st.name, "platform": std::env::consts::OS, "version": st.version, "games": own_games(&st) })
                    .to_string()
            };
            respond(&mut s, h.len, 200, &body).await
        }
        "/cloud/lobbies" if local => {
            let got = tokio::task::spawn_blocking(|| {
                ureq::get(&format!("https://{LOBBY_HOST}/lobbies"))
                    .set("Origin", ORIGIN)
                    .timeout(Duration::from_secs(10))
                    .call()
                    .map_err(|e| e.to_string())
                    .and_then(|r| r.into_string().map_err(|e| e.to_string()))
            })
            .await;
            match got {
                Ok(Ok(body)) => respond(&mut s, h.len, 200, &body).await,
                Ok(Err(e)) => respond(&mut s, h.len, 502, &json!({ "error": e }).to_string()).await,
                Err(_) => respond(&mut s, h.len, 502, "{\"error\":\"lobby unreachable\"}").await,
            }
        }
        _ => respond(&mut s, h.len, 404, "{\"error\":\"not found\"}").await,
    }
}

async fn respond(s: &mut TcpStream, head: usize, code: u16, body: &str) {
    let mut sink = vec![0u8; head];
    let _ = tokio::io::AsyncReadExt::read_exact(s, &mut sink).await;
    let reason = match code {
        200 => "OK",
        204 => "No Content",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Bad Gateway",
    };
    let out = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET\r\nAccess-Control-Allow-Private-Network: true\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = s.write_all(out.as_bytes()).await;
    let _ = s.shutdown().await;
}

fn ws_config() -> WebSocketConfig {
    let mut c = WebSocketConfig::default();
    c.max_message_size = Some(MAX_FRAME * 4);
    c.max_frame_size = Some(MAX_FRAME * 4);
    c
}

// ---- a LAN game: the internet lobby's Lobby object, kept in this app ----

enum Next {
    Go,
    Bye,
}

async fn room(s: TcpStream, id: String, q: HashMap<String, String>) {
    let Ok(ws) = tokio_tungstenite::accept_async_with_config(s, Some(ws_config())).await else { return };
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = unbounded_channel::<Message>();
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            let last = matches!(m, Message::Close(_));
            if sink.send(m).await.is_err() || last {
                break;
            }
        }
        let _ = sink.close().await;
    });
    let conn = CONN.fetch_add(1, Ordering::Relaxed);
    let name = clean_name(q.get("name"));
    let who = admit(&id, &q, name, tx.clone(), conn);
    let who = match who {
        Ok(who) => who,
        Err((code, why)) => {
            let _ = tx.send(close(code, why));
            drop(tx);
            let _ = writer.await;
            return;
        }
    };
    let mut bye = false;
    loop {
        let m = match timeout(STALE, stream.next()).await {
            Ok(Some(Ok(m))) => m,
            _ => break,
        };
        match m {
            Message::Text(t) if t.len() <= MAX_FRAME => {
                let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
                if let Next::Bye = on_message(&id, who, &v, &tx) {
                    bye = true;
                    let _ = tx.send(close(1000, "bye"));
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    gone(&id, who, conn, bye);
    drop(tx);
    let _ = timeout(Duration::from_secs(2), writer).await;
}

fn admit(id: &str, q: &HashMap<String, String>, name: String, tx: Tx, conn: u64) -> Result<u32, (u16, &'static str)> {
    let mut st = state();
    let token = random_hex();
    let (who, resumed) = if let Some(resume) = q.get("resume") {
        let who: u32 = resume.parse().map_err(|_| (4004, "no such game"))?;
        let room = st.rooms.get_mut(id).ok_or((4004, "no such game"))?;
        if room.tokens.get(&who) != q.get("token") || room.members.contains_key(&who) {
            return Err((4004, "no such game"));
        }
        room.away.remove(&who);
        (who, true)
    } else if q.get("role").is_some_and(|r| r == "host") {
        if st.rooms.contains_key(id) {
            return Err((4009, "game already has a host"));
        }
        st.rooms.insert(
            id.to_string(),
            Room {
                members: HashMap::new(),
                tokens: HashMap::new(),
                away: HashMap::new(),
                next: 1,
                locked: false,
                meta: None,
                created: Instant::now(),
            },
        );
        (0, false)
    } else {
        let room = st.rooms.get_mut(id).ok_or((4004, "no such game"))?;
        if !room.members.contains_key(&0) {
            return Err((4004, "no such game"));
        }
        if room.locked {
            return Err((4011, "the game has already started"));
        }
        if room.members.len() >= MAX_PEERS {
            return Err((4010, "game is full"));
        }
        room.next += 1;
        (room.next - 1, false)
    };
    let room = st.rooms.get_mut(id).expect("room");
    let token = if resumed { q.get("token").cloned().unwrap_or_default() } else { token };
    room.tokens.insert(who, token.clone());
    let _ = tx.send(text(&json!({ "t": "welcome", "id": who, "token": token, "resumed": resumed })));
    if !resumed {
        if let Some(host) = room.members.get(&0) {
            let _ = host.tx.send(text(&json!({ "t": "join", "id": who, "name": name })));
        }
    }
    room.members.insert(who, Member { name, tx, conn });
    Ok(who)
}

fn on_message(id: &str, who: u32, m: &Value, tx: &Tx) -> Next {
    let t = m["t"].as_str().unwrap_or("");
    if t == "ping" {
        let _ = tx.send(Message::Text("{\"t\":\"pong\"}".into()));
        return Next::Go;
    }
    if t == "bye" {
        return Next::Bye;
    }
    let mut st = state();
    let Some(room) = st.rooms.get_mut(id) else { return Next::Go };
    match t {
        "to" => {
            let out = text(&json!({ "t": "from", "from": who, "d": m["d"] }));
            if m["to"] == "*" {
                if who == 0 {
                    for (k, p) in &room.members {
                        if *k != 0 {
                            let _ = p.tx.send(out.clone());
                        }
                    }
                }
            } else if let Some(to) = m["to"].as_u64() {
                let to = to as u32;
                if who == 0 || to == 0 {
                    if let Some(p) = room.members.get(&to) {
                        let _ = p.tx.send(out);
                    }
                }
            }
        }
        "meta" if who == 0 => {
            let meta = &m["meta"];
            room.meta = (meta.is_object() && meta.to_string().len() <= 16 * 1024).then(|| meta.clone());
        }
        "lock" if who == 0 => room.locked = m["on"].as_bool().unwrap_or(false),
        "kick" if who == 0 => {
            if let Some(k) = m["id"].as_u64().map(|k| k as u32).filter(|k| *k != 0) {
                room.tokens.remove(&k);
                if let Some(p) = room.members.remove(&k) {
                    let _ = p.tx.send(close(4003, "removed by the host"));
                }
            }
        }
        _ => {}
    }
    Next::Go
}

fn gone(id: &str, who: u32, conn: u64, bye: bool) {
    let mut st = state();
    let Some(room) = st.rooms.get_mut(id) else { return };
    if room.members.get(&who).is_none_or(|m| m.conn != conn) {
        return;
    }
    room.members.remove(&who);
    if bye {
        left(&mut st, id, who, true);
        return;
    }
    room.away.insert(who, Instant::now() + AWAY_GRACE);
    let id = id.to_string();
    tokio::spawn(async move {
        tokio::time::sleep(AWAY_GRACE + Duration::from_millis(100)).await;
        let mut st = state();
        let Some(room) = st.rooms.get_mut(&id) else { return };
        let due = room.away.get(&who).is_some_and(|t| *t <= Instant::now());
        if due && !room.members.contains_key(&who) {
            room.away.remove(&who);
            left(&mut st, &id, who, false);
        }
    });
}

fn left(st: &mut State, id: &str, who: u32, bye: bool) {
    if who == 0 {
        if let Some(room) = st.rooms.remove(id) {
            for p in room.members.values() {
                let _ = p.tx.send(Message::Text("{\"t\":\"closed\"}".into()));
                let _ = p.tx.send(close(4000, "host left"));
            }
        }
        return;
    }
    let Some(room) = st.rooms.get_mut(id) else { return };
    room.tokens.remove(&who);
    if let Some(host) = room.members.get(&0) {
        let _ = host.tx.send(text(&json!({ "t": "leave", "id": who, "bye": bye })));
    }
}

// ---- the internet lobby, passed on with the origin it knows ----

async fn cloud(s: TcpStream, rest: String) {
    let Ok(inner) = tokio_tungstenite::accept_async_with_config(s, Some(ws_config())).await else { return };
    let url = format!("wss://{LOBBY_HOST}{rest}");
    let outer = match url.into_client_request() {
        Ok(mut req) => {
            req.headers_mut().insert("Origin", ORIGIN.parse().expect("origin"));
            timeout(Duration::from_secs(15), tokio_tungstenite::connect_async_with_config(req, Some(ws_config()), false)).await
        }
        Err(e) => Ok(Err(e)),
    };
    let (mut in_tx, mut in_rx) = inner.split();
    let outer = match outer {
        Ok(Ok((ws, _))) => ws,
        _ => {
            let _ = in_tx.send(close(1011, "the internet lobby could not be reached")).await;
            return;
        }
    };
    let (mut out_tx, mut out_rx) = outer.split();
    let up = async {
        while let Some(Ok(m)) = in_rx.next().await {
            let last = matches!(m, Message::Close(_));
            if out_tx.send(m).await.is_err() || last {
                break;
            }
        }
        let _ = out_tx.close().await;
    };
    let down = async {
        while let Some(Ok(m)) = out_rx.next().await {
            let last = matches!(m, Message::Close(_));
            if in_tx.send(m).await.is_err() || last {
                break;
            }
        }
        let _ = in_tx.close().await;
    };
    tokio::select! {
        _ = up => {},
        _ = down => {},
    }
}

#[cfg(test)]
mod connection_tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn mac_host_and_windows_guest_can_exchange_relay_messages() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            for _ in 0..2 {
                let (socket, addr) = listener.accept().await.unwrap();
                tokio::spawn(connection(socket, addr));
            }
        });
        let open = |role: &str, origin: &str| {
            let mut req = format!("ws://127.0.0.1:{port}/lobby/testlan123?role={role}&name=Player")
                .into_client_request().unwrap();
            req.headers_mut().insert("Origin", origin.parse().unwrap());
            req
        };
        let (mut host, _) = tokio_tungstenite::connect_async(open("host", "swr://localhost")).await.unwrap();
        let receive = |message: Message| serde_json::from_str::<Value>(message.to_text().unwrap()).unwrap();
        assert_eq!(receive(host.next().await.unwrap().unwrap())["t"], "welcome");
        let (mut guest, _) = tokio_tungstenite::connect_async(open("join", "http://swr.localhost")).await.unwrap();
        let welcome = receive(guest.next().await.unwrap().unwrap());
        assert_eq!(welcome["t"], "welcome");
        let join = receive(host.next().await.unwrap().unwrap());
        assert_eq!(join["id"], welcome["id"]);
        guest.send(text(&json!({"t":"to","to":0,"d":{"m":"hello"}}))).await.unwrap();
        let forwarded = receive(host.next().await.unwrap().unwrap());
        assert_eq!(forwarded["from"], welcome["id"]);
        assert_eq!(forwarded["d"]["m"], "hello");
        host.send(text(&json!({"t":"to","to":welcome["id"],"d":{"m":"state"}}))).await.unwrap();
        assert_eq!(receive(guest.next().await.unwrap().unwrap())["d"]["m"], "state");
        // Keep both sockets active across several beacon intervals; neither side should be dropped.
        for n in 0..12 {
            tokio::time::sleep(Duration::from_millis(250)).await;
            guest.send(text(&json!({"t":"to","to":0,"d":{"n":n}}))).await.unwrap();
            let msg = timeout(Duration::from_secs(2), host.next()).await.unwrap().unwrap().unwrap();
            assert_eq!(receive(msg)["d"]["n"], n);
            host.send(text(&json!({"t":"to","to":welcome["id"],"d":{"n":n}}))).await.unwrap();
            let msg = timeout(Duration::from_secs(2), guest.next()).await.unwrap().unwrap().unwrap();
            assert_eq!(receive(msg)["d"]["n"], n);
        }
        let _ = guest.close(None).await;
        let _ = host.close(None).await;
        server.await.unwrap();
    }
}

// ---- the LAN hall: who is on the network, and a chat everyone on it reads ----

fn hall_players(st: &State) -> Value {
    let mut names: Vec<String> = st.peers.values().filter(|p| p.seen.elapsed() < PEER_TTL).map(|p| p.name.clone()).collect();
    if !st.name.is_empty() {
        names.push(st.name.clone());
    }
    names.sort_by_key(|n| n.to_lowercase());
    names.dedup();
    json!({ "t": "players", "names": names })
}

fn hall_send(st: &mut State, m: &Value) {
    let msg = text(m);
    st.hall.retain(|(_, tx)| tx.send(msg.clone()).is_ok());
}

fn heard_chat(st: &mut State, key: String, name: &str, text: &str) {
    if st.heard.contains(&key) {
        return;
    }
    st.heard.push_back(key);
    if st.heard.len() > 200 {
        st.heard.pop_front();
    }
    let line = json!({ "t": "chat", "name": name, "text": text });
    st.chat.push_back(line.clone());
    if st.chat.len() > 100 {
        st.chat.pop_front();
    }
    hall_send(st, &line);
}

async fn hall(s: TcpStream, q: HashMap<String, String>) {
    let Ok(ws) = tokio_tungstenite::accept_async(s).await else { return };
    let (mut sink, mut stream) = ws.split();
    let (tx, mut rx) = unbounded_channel::<Message>();
    let conn = CONN.fetch_add(1, Ordering::Relaxed);
    {
        let mut st = state();
        st.name = clean_name(q.get("name"));
        st.hall.push((conn, tx.clone()));
        let players = hall_players(&st);
        hall_send(&mut st, &players);
    }
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(m).await.is_err() {
                break;
            }
        }
    });
    let mut last_say = Instant::now() - Duration::from_secs(5);
    while let Ok(Some(Ok(m))) = timeout(STALE, stream.next()).await {
        let Message::Text(t) = m else {
            if matches!(m, Message::Close(_)) {
                break;
            }
            continue;
        };
        if t.len() > 1024 {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(&t) else { continue };
        match v["t"].as_str() {
            Some("ping") => {
                let _ = tx.send(Message::Text("{\"t\":\"pong\"}".into()));
            }
            Some("name") => {
                let mut st = state();
                st.name = clean_name(v["name"].as_str().map(String::from).as_ref());
                let players = hall_players(&st);
                hall_send(&mut st, &players);
            }
            Some("say") => {
                let said = clean(v["text"].as_str().unwrap_or(""), CHAT_LEN);
                if said.is_empty() || last_say.elapsed() < Duration::from_millis(700) {
                    continue;
                }
                last_say = Instant::now();
                let key = random_hex();
                let name = {
                    let mut st = state();
                    let name = st.name.clone();
                    heard_chat(&mut st, key.clone(), &name, &said);
                    name
                };
                let out = json!({ "app": "swr-lan", "v": 1, "t": "chat", "from": me(), "key": key, "name": name, "text": said });
                // twice: a broadcast can be lost, and the key makes the second one a no-op
                for _ in 0..2 {
                    shout(&out.to_string()).await;
                    tokio::time::sleep(Duration::from_millis(60)).await;
                }
            }
            _ => {}
        }
    }
    state().hall.retain(|(c, _)| *c != conn);
    drop(tx);
    writer.abort();
}

// ---- the beacon: each app says on the network who it is and what it hosts ----

static UDP: OnceLock<Arc<UdpSocket>> = OnceLock::new();

fn udp_socket() -> std::io::Result<std::net::UdpSocket> {
    use socket2::{Domain, Protocol, Socket, Type};
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    s.set_reuse_address(true)?;
    s.set_broadcast(true)?;
    s.set_nonblocking(true)?;
    s.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, BEACON_PORT)).into())?;
    Ok(s.into())
}

/// sends one datagram to every network this machine is on (255.255.255.255 alone only reaches
/// the first network on macOS)
async fn shout(msg: &str) {
    let Some(sock) = UDP.get() else { return };
    let mut targets = vec![Ipv4Addr::BROADCAST];
    for (ip, bcast, _) in interfaces() {
        let b = bcast.unwrap_or_else(|| {
            let o = ip.octets();
            Ipv4Addr::new(o[0], o[1], o[2], 255)
        });
        if !targets.contains(&b) {
            targets.push(b);
        }
    }
    for t in targets {
        let _ = sock.send_to(msg.as_bytes(), (t, BEACON_PORT)).await;
    }
}

async fn beacon() {
    let sock = match udp_socket().and_then(UdpSocket::from_std) {
        Ok(s) => Arc::new(s),
        Err(e) => {
            eprintln!("lan: no beacon on port {BEACON_PORT}: {e}");
            return;
        }
    };
    let _ = UDP.set(sock.clone());
    tokio::spawn(async {
        let mut tick = tokio::time::interval(BEACON_EVERY);
        let mut players = String::new();
        loop {
            tick.tick().await;
            if port() == 0 {
                continue;
            }
            let msg = {
                let mut st = state();
                st.peers.retain(|_, p| p.seen.elapsed() < PEER_TTL);
                let now = hall_players(&st);
                if now.to_string() != players {
                    players = now.to_string();
                    hall_send(&mut st, &now);
                }
                let mut games = own_games(&st);
                // a datagram stays well under 64 KB: the per-mod listing is the first thing left out
                let mut msg = json!({ "app": "swr-lan", "v": 1, "t": "here", "from": me(), "name": st.name, "port": port(), "platform": std::env::consts::OS, "version": st.version, "games": games });
                if msg.to_string().len() > 48 * 1024 {
                    for g in &mut games {
                        if let Some(o) = g.as_object_mut() {
                            o.remove("content");
                        }
                    }
                    msg["games"] = json!(games);
                }
                msg.to_string()
            };
            shout(&msg).await;
        }
    });
    let mut buf = vec![0u8; 65536];
    loop {
        let Ok((n, from)) = sock.recv_from(&mut buf).await else {
            tokio::time::sleep(Duration::from_millis(50)).await;
            continue;
        };
        let Ok(v) = serde_json::from_slice::<Value>(&buf[..n]) else { continue };
        if v["app"] != "swr-lan" || v["from"].as_str().is_none_or(|f| f == me()) {
            continue;
        }
        let key = v["from"].as_str().unwrap_or_default().to_string();
        let name = clean_name(v["name"].as_str().map(String::from).as_ref());
        let mut st = state();
        match v["t"].as_str() {
            Some("here") => {
                let games = v["games"].as_array().cloned().unwrap_or_default();
                let port = v["port"].as_u64().unwrap_or(0) as u16;
                st.peers.insert(
                    key,
                    Peer {
                        name,
                        platform: clean(v["platform"].as_str().unwrap_or(""), 16),
                        version: clean(v["version"].as_str().unwrap_or(""), 32),
                        addr: from.ip(),
                        port,
                        games: games.into_iter().filter(|g| g["id"].is_string()).take(8).collect(),
                        seen: Instant::now(),
                    },
                );
            }
            Some("chat") => {
                let said = clean(v["text"].as_str().unwrap_or(""), CHAT_LEN);
                let k = clean(v["key"].as_str().unwrap_or(""), 64);
                if !said.is_empty() && !k.is_empty() {
                    heard_chat(&mut st, k, &name, &said);
                }
            }
            _ => {}
        }
    }
}
