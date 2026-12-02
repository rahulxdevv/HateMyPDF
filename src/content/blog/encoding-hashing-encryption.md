---
title: "Base64, Hashing and Encryption Are Not Interchangeable"
description: "Three things people confuse when handling sensitive files: encoding, one-way hashing and real encryption, with practical examples in the browser."
publishDate: 2026-08-07
tags: ["security", "developer", "privacy"]
draft: false
relatedTools: ["base64-decode", "hash-generator", "file-hash", "aes-encrypt-text", "encrypt-file"]
---

Base64 strings and hex digests look alike in a log file. Both are long and unreadable. Neither is encryption, and treating them as protection is a common and avoidable mistake.

The three concepts do different jobs:

- **Encoding** changes representation and is fully reversible. It offers no secrecy.
- **Hashing** is one-way by design. You can verify, you cannot recover.
- **Encryption** is reversible with a key. It is the only one that keeps content secret from someone without the key.

## Encoding: Base64 and hex

Base64 turns arbitrary bytes into a subset of ASCII characters so data can travel through systems that expect text. Every three bytes become four characters from an alphabet of 64 symbols. Padding with `=` keeps the output length a multiple of four.

```text
"Hello" -> SGVsbG8=
```

Hex encoding is simpler: each byte becomes two characters from 0 to 9 and a to f.

Encoding matters because real protocols are text-based. JSON cannot carry raw bytes directly, so binary data is often encoded. An email attachment, a data URL in CSS and a JWT payload all rely on some form of encoding.

None of them hide anything. Anyone with the string can decode it in a second. A Base64 password in a config file is a password in plain sight.

## Hashing: a fingerprint, not a lock

A cryptographic hash maps any input to a fixed-length output. The same input always produces the same output, and a small change produces a completely different one.

SHA-256 of `Hello` is:

```text
185f8db32271fe25f561a6fc938b2e264306ec304eda518007d1764826381969
```

Useful properties:

- **Deterministic**: the same file always hashes the same way.
- **Avalanche effect**: changing one character changes roughly half the output bits.
- **Preimage resistance**: you cannot work backwards from a digest to the input in feasible time.
- **Collision resistance**: finding two inputs with the same digest is infeasible for SHA-256.

This is why hashes appear in downloads, backups and password storage, although password storage needs a slow, salted function rather than plain SHA-256.

Hashers are also the fastest way to check whether two files are identical. Hashing both files with [File Hash](/tools/file-hash) gives a direct answer without comparing pixel by pixel.

### MD5 and SHA-1 are legacy

MD5 and SHA-1 are still used for non-security checksums and old systems, but practical collision attacks exist for both. For any security decision, use SHA-256 or stronger. [Hash Generator](/tools/hash-generator) computes several digests at once; compare a SHA-256 value, not an MD5 one, when integrity matters.

### Hashing is not password checking

A password hash needs a salt and a deliberately slow algorithm such as Argon2, scrypt or bcrypt. A plain SHA-256 digest of a password can be attacked at billions of guesses per second on a GPU. If you are storing passwords, follow current password-storage guidance rather than reusing the same hash you use for file checksums.

## Encryption: reversible with a key

Encryption transforms plaintext into ciphertext using an algorithm and a key. Without the key, the output should be indistinguishable from random data; with the key, it decrypts exactly.

Two shapes dominate:

- **Symmetric**, where the same key encrypts and decrypts. AES is the standard choice. AES-256 with GCM mode also authenticates the ciphertext, so tampering is detected rather than silently accepted.
- **Asymmetric**, where a public key encrypts and a private key decrypts. RSA and elliptic curve schemes are used for key exchange and signatures.

AES-GCM needs a unique nonce for every message under the same key. Reusing a nonce with the same key breaks the security guarantees of GCM. That is the detail implementations get wrong.

[HateMyPDF's AES Text Encrypt](/tools/aes-encrypt-text) uses AES-256-GCM with a key derived from your password and a random salt and nonce, all in the tab. The password is not stored. If you lose it, the ciphertext is unrecoverable.

[Encrypt File](/tools/encrypt-file) applies the same approach to a whole file, which is a practical way to keep a backup or a sensitive document safe before putting it in cloud storage.

## A comparison table

| Question | Encoding | Hashing | Encryption |
| --- | --- | --- | --- |
| Reversible? | Yes, by anyone | No | Only with the key |
| Needs a secret? | No | No | Yes |
| Protects confidentiality? | No | No | Yes |
| Detects changes? | No | Yes, if you compare digests | Yes, with an authenticated mode |
| Typical use | Transport, text-safe formats | Integrity checks, passwords, deduplication | Files, backups, messages |

## Common mistakes

- **"It is Base64, so it is safe."** It is not. Decode it before assuming otherwise.
- **Encrypting a hash.** The digest is already lossy and non-reversible; encrypting it gains little compared with protecting the real file.
- **Comparing MD5 values from different tools.** Some tools hash text and others hash file bytes. A text digest and a file digest of the same "content" are different values.
- **Sending the key with the file.** This is the most common real-world failure. Keep the key in a different channel.
- **Relying on a short password.** Key derivation slows guessing; it does not prevent it. A password that is easy to remember for you may be easy to guess for someone who knows you.

## Which tool for which job

- Need to move binary data through a text channel? **Base64 encode**.
- Need to prove a download was not corrupted? **SHA-256 hash**.
- Need to keep a file private in shared storage? **Encrypt file** with a strong password.
- Need a JWT signed correctly? That is signing, which is asymmetric cryptography. Inspect the token structure first with [JWT Inspector](/tools/jwt-inspector), then verify the signature properly.

Encoding, hashing and encryption each answer a different question. Getting them mixed up does not usually break anything visibly, which is exactly why the mistake persists.
