//! The building blocks of the encrypted chat, all from aws-lc-rs: Ed25519 signs, X25519 passes keys on, HKDF-SHA256
//! derives and AES-256-GCM seals. Every use has a label of its own, so nothing made for one can pass for another.

use aws_lc_rs::{
    aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    agreement::{self, PrivateKey, UnparsedPublicKey, X25519},
    digest, hkdf, rand,
    signature::{self, Ed25519KeyPair, KeyPair},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as BASE64};
use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error as _};

type Result<T> = std::result::Result<T, String>;

const SALT: &[u8] = b"brisa chat 1";

macro_rules! as_text {
    ($type:ty) => {
        impl Serialize for $type {
            fn serialize<S: Serializer>(&self, to: S) -> std::result::Result<S::Ok, S::Error> {
                to.serialize_str(&BASE64.encode(&self.0))
            }
        }

        impl<'de> Deserialize<'de> for $type {
            fn deserialize<D: Deserializer<'de>>(from: D) -> std::result::Result<Self, D::Error> {
                let text = String::deserialize(from)?;
                let bytes = BASE64.decode(text).map_err(D::Error::custom)?;
                Ok(Self(bytes.try_into().map_err(|_| D::Error::custom("wrong length"))?))
            }
        }
    };
}

/// 32 bytes that must not leave this computer, except sealed. Overwritten when dropped.
#[derive(Clone, PartialEq)]
pub struct Secret([u8; 32]);
as_text!(Secret);

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("Secret")
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        for byte in &mut self.0 {
            // SAFETY: a valid, aligned byte of this value. Volatile, so that the write is not left out.
            unsafe { std::ptr::write_volatile(byte, 0) };
        }
    }
}

/// A public key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Public(pub [u8; 32]);
as_text!(Public);

#[derive(Clone, Debug, PartialEq)]
pub struct Blob(pub Vec<u8>);
as_text!(Blob);

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Of the parts with their lengths, so that no two lists of parts look the same.
fn joined(label: &str, parts: &[&[u8]]) -> Vec<u8> {
    let mut all = Vec::new();
    for part in std::iter::once(&label.as_bytes()).chain(parts) {
        all.extend((part.len() as u64).to_be_bytes());
        all.extend(*part);
    }
    all
}

pub fn hash(label: &str, parts: &[&[u8]]) -> [u8; 32] {
    digest::digest(&digest::SHA256, &joined(label, parts)).as_ref().try_into().unwrap()
}

pub fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    rand::fill(&mut bytes).map_err(|_| "No random numbers")?;
    Ok(bytes)
}

impl Public {
    /// Its name in branches: hexadecimal, as some systems do not tell `a` from `A` in file names.
    pub fn id(&self) -> String {
        hex(&hash("id", &[&self.0])[..16])
    }

    pub fn verify(&self, label: &str, parts: &[&[u8]], signature: &Blob) -> bool {
        signature::UnparsedPublicKey::new(&signature::ED25519, self.0).verify(&joined(label, parts), &signature.0).is_ok()
    }
}

struct Length;
impl hkdf::KeyType for Length {
    fn len(&self) -> usize {
        32
    }
}

impl Secret {
    pub fn new() -> Result<Self> {
        Ok(Self(random()?))
    }

    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    /// Another key, from which this one cannot be found.
    pub fn derive(&self, label: &str, parts: &[&[u8]]) -> Self {
        let info = joined(label, parts);
        let key = hkdf::Salt::new(hkdf::HKDF_SHA256, SALT).extract(&self.0);
        let mut out = Self([0; 32]);
        // Both only fail for lengths that are too long.
        key.expand(&[&info], Length).and_then(|okm| okm.fill(&mut out.0)).expect("32 bytes");
        out
    }

    pub fn bytes(&self) -> &[u8; 32] {
        &self.0
    }

    fn signer(&self) -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&self.0).expect("a seed of 32 bytes")
    }

    pub fn signs_as(&self) -> Public {
        Public(self.signer().public_key().as_ref().try_into().unwrap())
    }

    pub fn sign(&self, label: &str, parts: &[&[u8]]) -> Blob {
        Blob(self.signer().sign(&joined(label, parts)).as_ref().to_vec())
    }

    fn receiver(&self) -> PrivateKey {
        PrivateKey::from_private_key(&X25519, &self.0).expect("a key of 32 bytes")
    }

    pub fn receives_as(&self) -> Public {
        Public(self.receiver().compute_public_key().expect("a valid key").as_ref().try_into().unwrap())
    }

    fn cipher(&self) -> LessSafeKey {
        LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &self.0).expect("a key of 32 bytes"))
    }

    /// The nonce goes first. `about` is not hidden, but opening fails when it is not the same.
    pub fn seal(&self, about: &[u8], plain: &[u8]) -> Result<Blob> {
        let nonce = random::<NONCE_LEN>()?;
        let mut data = plain.to_vec();
        self.cipher()
            .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(about), &mut data)
            .map_err(|_| "Could not be encrypted")?;
        Ok(Blob([&nonce[..], &data].concat()))
    }

    pub fn open(&self, about: &[u8], sealed: &Blob) -> Option<Vec<u8>> {
        let (nonce, data) = sealed.0.split_at_checked(NONCE_LEN)?;
        let mut data = data.to_vec();
        let nonce = Nonce::try_assume_unique_for_key(nonce).ok()?;
        Some(self.cipher().open_in_place(nonce, Aad::from(about), &mut data).ok()?.to_vec())
    }

    fn shared(&self, with: &Public, once: &Public, to: &Public) -> Option<Self> {
        agreement::agree(&self.receiver(), UnparsedPublicKey::new(&X25519, with.0), (), |shared| {
            let shared: [u8; 32] = shared.try_into().map_err(|_| ())?;
            Ok(Secret(shared).derive("to", &[&once.0, &to.0]))
        })
        .ok()
    }

    /// Opens what was sealed with [`seal_to`] for this key.
    pub fn open_from(&self, about: &[u8], sealed: &Blob) -> Option<Vec<u8>> {
        let (once, data) = sealed.0.split_at_checked(32)?;
        let once = Public(once.try_into().ok()?);
        self.shared(&once, &once, &self.receives_as())?.open(about, &Blob(data.to_vec()))
    }
}

/// Only the one with the private half of `to` can open it. The key used on this side is forgotten at once.
pub fn seal_to(to: &Public, about: &[u8], plain: &[u8]) -> Result<Blob> {
    let mine = Secret::new()?;
    let once = mine.receives_as();
    let key = mine.shared(to, &once, to).ok_or("This key cannot be used")?;
    Ok(Blob([&once.0[..], &key.seal(about, plain)?.0].concat()))
}

/// To one of a few sizes, so that the length says little about the text.
pub fn pad(mut text: Vec<u8>) -> Vec<u8> {
    text.push(1);
    let size = text.len().max(256).next_power_of_two();
    text.resize(size, 0);
    text
}

pub fn unpad(mut text: Vec<u8>) -> Option<Vec<u8>> {
    let end = text.iter().rposition(|b| *b != 0)?;
    (text[end] == 1).then(|| {
        text.truncate(end);
        text
    })
}

/// The key of an hour, of which later ones can be worked out and earlier ones cannot.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hourly {
    pub hour: u64,
    key: Secret,
}

impl Hourly {
    pub fn new(hour: u64, key: Secret) -> Self {
        Self { hour, key }
    }

    /// Whether it changed. The key it had is gone then.
    pub fn advance(&mut self, hour: u64) -> bool {
        let changes = hour > self.hour;
        while self.hour < hour {
            self.key = self.key.derive("next hour", &[]);
            self.hour += 1;
        }
        changes
    }

    pub fn at(&self, hour: u64) -> Option<Self> {
        let mut key = self.clone();
        key.advance(hour);
        (key.hour == hour).then_some(key)
    }

    /// For the messages one computer sends in this hour.
    pub fn of(&self, device: &Public) -> Secret {
        self.key.derive("messages", &[&device.0])
    }

    pub fn bytes(&self) -> &[u8; 32] {
        &self.key.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_answers() {
        // RFC 8032, test 1, and RFC 7748, section 5.2 after one round.
        let bytes = |text: &str| -> [u8; 32] {
            let list: Vec<u8> = (0..64).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect();
            list.try_into().unwrap()
        };
        let seed = Secret(bytes("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60"));
        assert_eq!(hex(&seed.signs_as().0), "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
        let mut nine = [0; 32];
        nine[0] = 9;
        assert_eq!(hex(&Secret(nine).receives_as().0), "422c8e7a6227d7bca1350b3e2bb7279f7897b87bb6854b783c60e80311ae3079");
    }

    #[test]
    fn a_change_anywhere_is_noticed() {
        let key = Secret::new().unwrap();
        let sealed = key.seal(b"chat 1", b"hello").unwrap();
        assert_eq!(key.open(b"chat 1", &sealed).as_deref(), Some(&b"hello"[..]));
        assert_eq!(key.open(b"chat 2", &sealed), None);
        for at in 0..sealed.0.len() {
            let mut changed = sealed.clone();
            changed.0[at] ^= 1;
            assert_eq!(key.open(b"chat 1", &changed), None);
        }
        assert_eq!(key.open(b"chat 1", &Blob(vec![1; 5])), None);

        let public = key.signs_as();
        let signature = key.sign("a", &[b"bc", b"d"]);
        assert!(public.verify("a", &[b"bc", b"d"], &signature));
        assert!(!public.verify("a", &[b"b", b"cd"], &signature), "the parts are told apart");
        assert!(!public.verify("b", &[b"bc", b"d"], &signature), "and what it is for");
    }

    #[test]
    fn sealed_for_one_receiver() {
        let (one, two) = (Secret::new().unwrap(), Secret::new().unwrap());
        let sealed = seal_to(&one.receives_as(), b"x", b"key").unwrap();
        assert_eq!(one.open_from(b"x", &sealed).as_deref(), Some(&b"key"[..]));
        assert_eq!(two.open_from(b"x", &sealed), None);
        assert_eq!(one.open_from(b"y", &sealed), None);
        assert!(seal_to(&Public([0; 32]), b"x", b"key").is_err(), "a key that makes the shared one known");
    }

    #[test]
    fn hours_only_go_forward() {
        let start = Hourly::new(10, Secret::new().unwrap());
        let mut later = start.clone();
        assert!(later.advance(13));
        assert!(!later.advance(12));
        assert_eq!(later.at(12), None);
        assert_eq!(start.at(15), later.at(15));
        assert_ne!(start.at(11).unwrap().key, start.at(12).unwrap().key);
    }

    #[test]
    fn padding() {
        for length in [0, 1, 254, 255, 256, 5000] {
            let text = vec![0; length];
            let padded = pad(text.clone());
            assert!(padded.len().is_power_of_two() && padded.len() >= 256);
            assert_eq!(unpad(padded), Some(text));
        }
        assert_eq!(unpad(vec![0; 256]), None);
    }
}
