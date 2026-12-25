import {
  createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign, verify,
  type KeyObject,
} from 'node:crypto';
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';

/*
 * Each PriceDeck has two key pairs: one signs what it sends (Ed25519) and the other receives (X25519).
 * A file is made for one person: only their private key opens it, and the signature proves who sent it.
 *
 * File: MAGIC | one-time public key (32) | iv (12) | encrypted content | tag (16)
 * Content: public signing key of the sender (32) | signature (64) | message
 */
const MAGIC = Buffer.from('PRICEDECK1\n');
const LABEL = Buffer.from('pricedeck-share-v1');
const CODE_PREFIX = 'pd1-';
const KEY = 32;
const IV = 12;
const TAG = 16;
const SIGNATURE = 64;
const HEADER = MAGIC.length + KEY;

interface PublicKeys {
  sign: Buffer;
  box: Buffer;
}

export class Identity {
  /** What a friend needs to know. It is not a secret. */
  readonly code: string;
  private readonly signKey: KeyObject;
  private readonly boxKey: KeyObject;
  private readonly keys: PublicKeys;

  constructor(signKey: KeyObject, boxKey: KeyObject) {
    this.signKey = signKey;
    this.boxKey = boxKey;
    this.keys = { sign: rawKey(signKey), box: rawKey(boxKey) };
    this.code = toCode(this.keys);
  }

  static create(): Identity {
    return new Identity(generateKeyPairSync('ed25519').privateKey, generateKeyPairSync('x25519').privateKey);
  }

  /** The keys stay in their own file: they never go to the screen of the data, to the test database or away with a reset. */
  static load(path: string): Identity {
    let saved: string;
    try {
      saved = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const created = Identity.create();
      const text = (key: KeyObject) => key.export({ format: 'der', type: 'pkcs8' }).toString('base64');
      // Written aside first, so a power cut never leaves half a key.
      const file = openSync(`${path}.new`, 'w', 0o600);
      writeSync(file, JSON.stringify({ sign: text(created.signKey), box: text(created.boxKey) }));
      fsyncSync(file);
      closeSync(file);
      renameSync(`${path}.new`, path);
      return created;
    }
    const { sign: signText, box } = JSON.parse(saved) as { sign: string; box: string };
    const key = (text: string) => createPrivateKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'pkcs8' });
    return new Identity(key(signText), key(box));
  }

  /** The same numbers appear on both sides. When they differ, someone changed a code on the way. */
  safetyNumber(friendCode: string): string {
    const both = [this.code, friendCode].sort().join('|');
    const digest = createHash('sha512').update(LABEL).update(both).digest();
    // Six groups of five digits: too many to look for another code that gives the same.
    return Array.from({ length: 6 }, (_, index) => String(digest.readUIntBE(index * 6, 6) % 100_000).padStart(5, '0')).join(' ');
  }

  seal(message: Buffer, friendCode: string): Buffer {
    const friend = readCode(friendCode);
    if (!friend) throw new Error('Invalid code');
    const once = generateKeyPairSync('x25519').privateKey;
    const header = Buffer.concat([MAGIC, rawKey(once)]);
    const signature = sign(null, signed(header, friend.box, message), this.signKey);
    const iv = randomBytes(IV);
    const cipher = createCipheriv('aes-256-gcm', secret(once, friend.box, header, friend.box), iv, { authTagLength: TAG });
    cipher.setAAD(header);
    return Buffer.concat([header, iv, cipher.update(Buffer.concat([this.keys.sign, signature, message])), cipher.final(), cipher.getAuthTag()]);
  }

  /** Null when it is damaged or was made for someone else. Gives the public signing key of who sent it, already proven. */
  open(file: Buffer): { message: Buffer; signer: string } | null {
    if (file.length < HEADER + IV + KEY + SIGNATURE + TAG || !file.subarray(0, MAGIC.length).equals(MAGIC)) return null;
    const header = file.subarray(0, HEADER);
    try {
      const key = secret(this.boxKey, header.subarray(MAGIC.length), header, this.keys.box);
      const decipher = createDecipheriv('aes-256-gcm', key, file.subarray(HEADER, HEADER + IV), { authTagLength: TAG });
      decipher.setAAD(header);
      decipher.setAuthTag(file.subarray(-TAG));
      const content = Buffer.concat([decipher.update(file.subarray(HEADER + IV, -TAG)), decipher.final()]);
      const signer = content.subarray(0, KEY);
      const message = content.subarray(KEY + SIGNATURE);
      const isGenuine = verify(null, signed(header, this.keys.box, message), publicKey('Ed25519', signer), content.subarray(KEY, KEY + SIGNATURE));
      return isGenuine ? { message, signer: signer.toString('base64url') } : null;
    } catch {
      return null;
    }
  }
}

/** Spaces and line breaks come along when a code is copied from a message. Null when it is not a code. */
export function normalizeCode(text: string): string | null {
  const code = text.replace(/\s/g, '');
  return readCode(code) ? code : null;
}

export function signerOf(code: string): string | null {
  return readCode(code)?.sign.toString('base64url') ?? null;
}

/** The end repeats part of a digest, so a code that was cut or mistyped is noticed. */
function toCode({ sign: signing, box }: PublicKeys): string {
  const keys = Buffer.concat([signing, box]);
  return CODE_PREFIX + Buffer.concat([keys, checkOf(keys)]).toString('base64url');
}

function readCode(code: string): PublicKeys | null {
  if (!code.startsWith(CODE_PREFIX)) return null;
  const bytes = Buffer.from(code.slice(CODE_PREFIX.length), 'base64url');
  const keys = bytes.subarray(0, 2 * KEY);
  if (bytes.length !== 2 * KEY + 5 || !bytes.subarray(2 * KEY).equals(checkOf(keys))) return null;
  const read = { sign: keys.subarray(0, KEY), box: keys.subarray(KEY) };
  // Only the exact text counts, so one friend never has two codes.
  return toCode(read) === code ? read : null;
}

function checkOf(keys: Buffer): Buffer {
  return createHash('sha256').update(keys).digest().subarray(0, 5);
}

/** The receiver is part of what is signed, so a friend cannot pass the file on as if it was made for another person. */
function signed(header: Buffer, receiver: Buffer, message: Buffer): Buffer {
  return Buffer.concat([LABEL, header, receiver, message]);
}

function secret(own: KeyObject, other: Buffer, header: Buffer, receiver: Buffer): Buffer {
  const shared = diffieHellman({ privateKey: own, publicKey: publicKey('X25519', other) });
  return Buffer.from(hkdfSync('sha256', shared, header, Buffer.concat([LABEL, receiver]), 32));
}

function publicKey(curve: 'Ed25519' | 'X25519', raw: Buffer): KeyObject {
  return createPublicKey({ key: { kty: 'OKP', crv: curve, x: raw.toString('base64url') }, format: 'jwk' });
}

function rawKey(key: KeyObject): Buffer {
  return Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x!, 'base64url');
}
