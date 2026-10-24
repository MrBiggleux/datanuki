fn main() {
    // Icônes changées : script relancé et application recompilée. Sans cela, `tauri-build`
    // (icône de l'exécutable Windows : barre des tâches, menu Démarrer) et `generate_context!`
    // (icône de la fenêtre) gardent les anciennes après une compilation incrémentale.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
