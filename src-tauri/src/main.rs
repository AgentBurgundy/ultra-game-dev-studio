#![cfg_attr(windows, windows_subsystem = "windows")]

fn main() {
    if std::env::args_os().nth(1).is_some_and(|a|a=="--studio-director-mcp") {
        return ugds_lib::run_director_mcp();
    }
    ugds_lib::acp::provider_history_entry();
    ugds_lib::run()
}
