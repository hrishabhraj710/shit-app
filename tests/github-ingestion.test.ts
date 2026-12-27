import { describe, it, expect } from 'vitest';
import { encryptSecret, decryptSecret } from '@/lib/github/crypto';

describe('GitHub ingestion security/helpers', () => {
  it('encrypts and decrypts tokens server-side', () => {
    const enc = encryptSecret('ghp_test_token_1234567890');
    expect(enc.ciphertext).not.toContain('ghp_test');
    const dec = decryptSecret(enc);
    expect(dec).toBe('ghp_test_token_1234567890');
  });

  it('produces different ciphertext for same token (random IV)', () => {
    const a = encryptSecret('same');
    const b = encryptSecret('same');
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
});
