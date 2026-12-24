//! Links on the app's pages that ask for a new window (Discord, GitHub, Patreon...): the
//! webview drops those by itself, so they open in the player's own browser.

use tauri::Url;

/// Only real web addresses leave the app: its own pages are served by the app alone, and
/// other schemes could start any program on the computer.
fn belongs_in_browser(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.host_str() != Some("swr.localhost")
}

pub fn open_in_browser(url: &Url) {
    if !belongs_in_browser(url) {
        return;
    }
    if let Err(error) = open::that_detached(url.as_str()) {
        eprintln!("could not open {url} in the browser: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn leaves_the_app(address: &str) -> bool {
        belongs_in_browser(&address.parse().unwrap())
    }

    #[test]
    fn web_addresses_open_in_the_browser() {
        assert!(leaves_the_app("https://discord.gg/KMv48XHfQe"));
        assert!(leaves_the_app("http://example.com/?a=1&b=2"));
    }

    #[test]
    fn own_pages_and_other_schemes_stay_out_of_the_browser() {
        assert!(!leaves_the_app("http://swr.localhost/play.html"));
        assert!(!leaves_the_app("swr://localhost/play.html"));
        assert!(!leaves_the_app("file:///C:/Windows/System32/calc.exe"));
        assert!(!leaves_the_app("about:blank"));
        assert!(!leaves_the_app("steam://run/32470"));
    }
}
