//! How MinIO's admin API seals what has secrets in it: 32 bytes of salt, one that names the cipher, 8 of nonce, and pieces
//! of 16 KB, each with its number. The key comes from the secret of who asks.

use super::Result;
use argon2::{Algorithm, Argon2, Params, Version};
use aws_lc_rs::{
    aead::{AES_256_GCM, Aad, CHACHA20_POLY1305, LessSafeKey, Nonce, UnboundKey},
    rand,
};

const AES: u8 = 0;
const CHACHA: u8 = 1;
const PIECE: usize = 16 * 1024;
const TAG: usize = 16;
const HEAD: usize = 41;
const WRONG: &str = "The server’s answer could not be opened.";

fn key(secret: &str, salt: &[u8], cipher: u8) -> Result<LessSafeKey> {
    let cipher = match cipher {
        AES => &AES_256_GCM,
        CHACHA => &CHACHA20_POLY1305,
        _ => return Err("This server seals its answers in a way that Brisa does not know.".into()),
    };
    let mut key = [0; 32];
    let params = Params::new(64 * 1024, 1, 4, Some(32)).map_err(|e| e.to_string())?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(secret.as_bytes(), salt, &mut key).map_err(|e| e.to_string())?;
    Ok(LessSafeKey::new(UnboundKey::new(cipher, &key).map_err(|_| WRONG)?))
}

fn nonce(start: &[u8], number: u32) -> Nonce {
    let mut all = [0; 12];
    all[..8].copy_from_slice(start);
    all[8..].copy_from_slice(&number.to_le_bytes());
    Nonce::assume_unique_for_key(all)
}

/// What each piece is bound to: whether it is the last, and the seal of nothing with the first number.
fn bound(key: &LessSafeKey, start: &[u8]) -> Result<Vec<u8>> {
    let mut none = Vec::new();
    key.seal_in_place_append_tag(nonce(start, 0), Aad::empty(), &mut none).map_err(|_| WRONG)?;
    Ok([vec![0], none].concat())
}

pub fn seal(secret: &str, text: &[u8]) -> Result<Vec<u8>> {
    let mut out = vec![0; HEAD];
    rand::fill(&mut out).map_err(|_| "There are no random numbers.")?;
    out[32] = AES;
    let key = key(secret, &out[..32], AES)?;
    let start = out[33..HEAD].to_vec();
    let mut bound = bound(&key, &start)?;
    let last = text.len().div_ceil(PIECE).max(1);
    for number in 1..=last {
        let mut piece = text[(number - 1) * PIECE..text.len().min(number * PIECE)].to_vec();
        bound[0] = if number == last { 0x80 } else { 0 };
        key.seal_in_place_append_tag(nonce(&start, number as u32), Aad::from(&bound), &mut piece).map_err(|_| WRONG)?;
        out.append(&mut piece);
    }
    Ok(out)
}

pub fn open(secret: &str, sealed: &[u8]) -> Result<Vec<u8>> {
    if sealed.len() < HEAD + TAG {
        return Err(WRONG.into());
    }
    let key = key(secret, &sealed[..32], sealed[32])?;
    let start = &sealed[33..HEAD];
    let mut bound = bound(&key, start)?;
    let mut pieces = sealed[HEAD..].chunks(PIECE + TAG).enumerate().peekable();
    let mut out = Vec::with_capacity(sealed.len());
    while let Some((i, piece)) = pieces.next() {
        bound[0] = if pieces.peek().is_none() { 0x80 } else { 0 };
        let mut piece = piece.to_vec();
        out.extend_from_slice(key.open_in_place(nonce(start, i as u32 + 1), Aad::from(&bound), &mut piece).map_err(|_| WRONG)?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_what_it_seals() {
        for size in [0, 5, PIECE, PIECE + 1, 3 * PIECE] {
            let text = vec![7; size];
            let sealed = seal("secret", &text).unwrap();
            assert_eq!(open("secret", &sealed).unwrap(), text);
            assert!(open("other", &sealed).is_err() && open("secret", &sealed[..sealed.len() - 1]).is_err());
        }
    }
}
