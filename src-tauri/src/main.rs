#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    if std::env::args_os().nth(1).is_some_and(|a|a=="--studio-director-mcp") {
        if std::env::args_os().nth(2).is_some() { return; }
        return ugds_lib::run_director_mcp();
    }
    ugds_lib::run()
}
