// Évite l'ouverture d'une console en plus de la fenêtre sous Windows (en release).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Linux : dossier d'Oracle Instant Client des réglages placé dans LD_LIBRARY_PATH
    // (relance unique au démarrage).
    datanuki_lib::relaunch_for_oracle_client();
    datanuki_lib::run()
}
