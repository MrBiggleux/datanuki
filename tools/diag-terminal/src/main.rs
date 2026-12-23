//! Diagnostic temporaire : vrai SQL*Plus dans ConPTY, vers une adresse où rien n'écoute.
use bestiaire_terminal::{Command, Event, Prompt, Size, Terminal};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const SECRET: &str = "s3cr3t-fictif";

fn run(name: &str, dir: &str, pattern: Option<&str>, cpr: Option<u64>, typed: Option<&str>) {
    println!("\n===== {name} (motif {pattern:?}, réponse du curseur {cpr:?} ms)");
    let exe = if cfg!(windows) { "sqlplus.exe" } else { "sqlplus" };
    let var = if cfg!(windows) { "PATH" } else { "LD_LIBRARY_PATH" };
    let old = std::env::var(var).unwrap_or_default();
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut command = Command::new(std::path::Path::new(dir).join(exe))
        .args(["-L", "hr@\"//127.0.0.1:9/X\""])
        .env(var, format!("{dir}{sep}{old}"))
        .env("NLS_LANG", if cfg!(windows) { ".WE8MSWIN1252" } else { ".AL32UTF8" });
    if let Some(p) = pattern {
        command = command.answer(Prompt::new(p, SECRET));
    }
    let (tx, rx) = mpsc::channel();
    let start = Instant::now();
    let terminal = Terminal::spawn(command, Size::new(24, 100), move |e| {
        let _ = tx.send((start.elapsed(), e));
    })
    .unwrap();
    let (mut asked, mut replied, mut prompt_at, mut sent) = (None, false, None::<Instant>, false);
    let mut all = Vec::new();
    let end = Instant::now() + Duration::from_secs(20);
    while Instant::now() < end {
        if let (Some(at), Some(delay), false) = (asked, cpr, replied) {
            if Instant::now() >= at + Duration::from_millis(delay) {
                replied = true;
                println!("  {:?} > réponse du curseur", start.elapsed());
                let _ = terminal.write(b"\x1b[1;1R");
            }
        }
        if let (Some(at), Some(text), false) = (prompt_at, typed, sent) {
            if at.elapsed() > Duration::from_millis(1500) {
                sent = true;
                println!("  {:?} > saisie", start.elapsed());
                let _ = terminal.write(text.as_bytes());
            }
        }
        match rx.recv_timeout(Duration::from_millis(20)) {
            Ok((t, Event::Output(b))) => {
                println!("  {t:?} {:?}", String::from_utf8_lossy(&b));
                if b.windows(4).any(|w| w == b"\x1b[6n") {
                    asked = Some(Instant::now());
                }
                all.extend(b);
                if prompt_at.is_none() && String::from_utf8_lossy(&all).contains("password:") {
                    prompt_at = Some(Instant::now());
                }
            }
            Ok((t, e)) => {
                println!("  {t:?} {e:?}");
                if matches!(e, Event::Exit(_)) {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&all);
    println!("  secret visible : {}", text.contains(SECRET));
    println!("  ORA : {:?}", text.match_indices("ORA-").map(|(i, _)| text[i..].chars().take(9).collect::<String>()).collect::<Vec<_>>());
}

fn main() {
    let dir = std::env::args().nth(1).expect("dossier d'Instant Client");
    let typed = format!("{SECRET}\r");
    run("comme aujourd'hui", &dir, Some("enter password:"), Some(0), None);
    run("réponse tardive", &dir, Some("enter password:"), Some(1500), None);
    run("sans réponse", &dir, Some("enter password:"), None, None);
    run("motif « : »", &dir, Some(":"), Some(0), None);
    run("tapé à la main", &dir, None, Some(0), Some(&typed));
    run("mot de passe vide", &dir, None, Some(0), Some("\r"));
}
