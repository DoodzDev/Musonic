/**
 * @file SetupPage.tsx
 * @description A server without any account: its first one, the administrator, is created here
 *   and signed in. Shown in place of the sign-in page, which nobody could pass.
 * @author DoodzProg
 * @version 1.0.0
 * @license CC-BY-NC-4.0
 */

import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, session } from '../api.ts';
import { ErrorLine } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { PasswordFields, PublicBox } from './LinkPage.tsx';
import { passwordProblem } from './links.ts';

export function SetupPage({ onSignedIn, onTaken }: { onSignedIn: () => void; onTaken: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, confirm);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token: string }>('/v1/setup', { method: 'POST', body: { username: username.trim(), password, client: 'Musonic Console' }, auth: false });
      session.set(r.token);
      onSignedIn();
      navigate('/', { replace: true });
    } catch (err) {
      // Someone else, or the command line, created it meanwhile.
      if (err instanceof ApiError && err.status === 409) return onTaken();
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <PublicBox>
      <h1>{t.setup.title}</h1>
      <form onSubmit={submit}>
        <p className="sub muted">{t.setup.sub}</p>
        <div className="field"><label htmlFor="name">{t.login.name}</label><input id="name" className="input" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} /></div>
        <PasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
        <button className="btn primary block" disabled={busy || !username.trim()}>{t.setup.create}</button>
        <ErrorLine error={error} />
      </form>
    </PublicBox>
  );
}
