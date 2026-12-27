import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { decryptSecret } from '@/lib/github/crypto';

export async function requireUser() {
  const user = await getAuthUser();
  if (!user) return null;
  return user;
}

export async function getDecryptedGitHubToken(userId: string): Promise<string | null> {
  const conn = await DataRepository.getGitHubConnection(userId);
  if (!conn || !conn.connected || !conn.token_ciphertext || !conn.token_iv || !conn.token_tag) return null;
  if (conn.revoked_at) return null;
  try {
    return decryptSecret({ ciphertext: conn.token_ciphertext, iv: conn.token_iv, tag: conn.token_tag });
  } catch {
    return null;
  }
}
