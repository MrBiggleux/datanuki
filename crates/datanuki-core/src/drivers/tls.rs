//! TLS par rustls (PostgreSQL) : vérification du certificat par les autorités du système
//! (`verify-full`), ou chiffrement sans vérification (`require`, `prefer`), comme libpq.

use std::sync::Arc;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::{verify_tls12_signature, verify_tls13_signature, CryptoProvider};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, RootCertStore, SignatureScheme};

/// Fournisseur cryptographique du processus (ring), installé une fois : les pilotes qui
/// construisent leur propre configuration rustls (tiberius) en ont besoin.
pub(crate) fn ensure_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

fn provider() -> Arc<CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

/// Configuration TLS : `verify` vérifie le certificat et le nom du serveur.
pub(crate) fn client_config(verify: bool) -> ClientConfig {
    ensure_provider();
    let builder = ClientConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .expect("versions TLS par défaut");
    if verify {
        builder
            .with_root_certificates(roots())
            .with_no_client_auth()
    } else {
        builder
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(AcceptAnyCertificate(provider())))
            .with_no_client_auth()
    }
}

/// Autorités : celles de Mozilla (compilées), et celles du système (autorité d'entreprise
/// installée par l'administrateur ou l'utilisateur).
fn roots() -> RootCertStore {
    let mut roots = RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    #[cfg(not(target_os = "android"))]
    let system = rustls_native_certs::load_native_certs().certs;
    #[cfg(target_os = "android")]
    let system = android::installed();
    for cert in system {
        let _ = roots.add(cert);
    }
    roots
}

/// Android range ses autorités en un fichier chacune, dans des dossiers que `rustls-native-certs` ne
/// connaît pas.
#[cfg(any(target_os = "android", test))]
mod android {
    use std::path::Path;

    use rustls::pki_types::pem::PemObject;
    use rustls::pki_types::CertificateDer;

    /// Autorités du système (Android 14 et suivants, puis avant) et ajoutées par l'utilisateur
    /// (Paramètres › Sécurité), sauf celles qu'il a désactivées.
    #[cfg(target_os = "android")]
    pub fn installed() -> Vec<CertificateDer<'static>> {
        // Un profil (compte professionnel) a son dossier : numéro tiré de l'identifiant du processus.
        // SAFETY: `getuid` n'a ni argument ni échec possible.
        let profile = unsafe { libc::getuid() } / 100_000;
        let user = std::path::PathBuf::from(format!("/data/misc/user/{profile}"));
        let system = [
            Path::new("/apex/com.android.conscrypt/cacerts"),
            Path::new("/system/etc/security/cacerts"),
        ];
        let system = system.iter().find(|dir| dir.is_dir());
        let mut certs = system
            .map(|dir| read(dir, Some(&user.join("cacerts-removed"))))
            .unwrap_or_default();
        certs.extend(read(&user.join("cacerts-added"), None));
        certs
    }

    /// Certificats d'un dossier (PEM ou DER), sans ceux dont le nom est dans `removed`.
    pub fn read(dir: &Path, removed: Option<&Path>) -> Vec<CertificateDer<'static>> {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|e| !removed.is_some_and(|r| r.join(e.file_name()).exists()))
            .filter_map(|e| std::fs::read(e.path()).ok())
            .filter_map(|bytes| match CertificateDer::from_pem_slice(&bytes) {
                Ok(cert) => Some(cert),
                // DER : une séquence ASN.1 ; tout autre fichier est ignoré.
                Err(_) if bytes.first() == Some(&0x30) => Some(CertificateDer::from(bytes)),
                Err(_) => None,
            })
            .collect()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn dossier_d_android_pem_der_et_desactives() {
            let root = tempfile::tempdir().unwrap();
            let (system, removed) = (root.path().join("cacerts"), root.path().join("removed"));
            std::fs::create_dir_all(&system).unwrap();
            std::fs::create_dir_all(&removed).unwrap();
            // Fichier d'Android : le PEM, puis le certificat en clair.
            let pem =
                "-----BEGIN CERTIFICATE-----\nMAMCAQE=\n-----END CERTIFICATE-----\nCertificate:\n";
            std::fs::write(system.join("a.0"), pem).unwrap();
            std::fs::write(system.join("b.0"), [0x30, 0x03, 0x02, 0x01, 0x02]).unwrap();
            std::fs::write(system.join("c.0"), pem).unwrap();
            std::fs::write(system.join("notes.txt"), "rien").unwrap();
            std::fs::write(removed.join("c.0"), "").unwrap();
            let certs = read(&system, Some(&removed));
            let mut found: Vec<Vec<u8>> = certs.iter().map(|c| c.to_vec()).collect();
            found.sort();
            assert_eq!(found, [[48, 3, 2, 1, 1], [48, 3, 2, 1, 2]]);
            assert!(read(&root.path().join("absent"), None).is_empty());
        }
    }
}

/// Autorités d'Android pour tiberius, qui charge les siennes lui-même : celles de Mozilla, plus
/// celles de l'appareil. Une seule illisible ferait échouer la connexion : écartée avant.
#[cfg(target_os = "android")]
pub fn trust_android(ms: &mut tiberius::Config) {
    ms.trust_webpki_roots();
    for cert in android::installed() {
        if RootCertStore::empty().add(cert.clone()).is_ok() {
            ms.trust_cert_ca_bundle(cert.to_vec());
        }
    }
}

/// Client HTTP de l'application (IA, téléchargements). Android : `reqwest` y passerait par le
/// vérificateur Java du système, à initialiser et à livrer à part ; mêmes autorités que les
/// pilotes à la place. Ailleurs, sa vérification habituelle.
pub fn http_client() -> reqwest::ClientBuilder {
    ensure_provider();
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_backend_preconfigured(client_config(true));
    builder
}

/// Accepte tout certificat (chiffrement sans authentification du serveur).
#[derive(Debug)]
struct AcceptAnyCertificate(Arc<CryptoProvider>);

impl ServerCertVerifier for AcceptAnyCertificate {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls12_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls13_signature(
            message,
            cert,
            dss,
            &self.0.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}
