#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
mod borders;
mod civic;
mod crisis;
mod diplomacy;
mod economy_view;
mod flags_data;
mod investment;
mod locale;
mod objectives;
#[cfg(test)]
mod parity;
mod placements;
mod politics;
mod profile_data;
mod profiles;
mod sim;
mod snapshot;
mod sorted_flags;
mod sorted_portraits;
mod terrain;
mod territory;
mod web_import;
#[cfg(windows)]
mod windows;
mod world;

fn main() {
    #[cfg(windows)]
    windows::run();
    #[cfg(not(windows))]
    eprintln!("This native build currently supports Windows.");
}
