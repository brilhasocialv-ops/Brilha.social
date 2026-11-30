import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { Profile } from './lib/supabase';

type Mode = 'login' | 'signup' | 'recovery';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mode, setMode] = useState<Mode>('login');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!alive) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) setProfile(null);
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfile(null);
      return;
    }
    let alive = true;
    const loadProfile = async () => {
      const { data, error: profileError } = await supabase!
        .from('profiles')
        .select('id,name,username,avatar_url,bio,role,created_at,updated_at')
        .eq('id', session.user.id)
        .single();
      if (!alive) return;
      if (profileError) setError(profileError.message);
      else setProfile(data as Profile);
    };
    void loadProfile();
    return () => { alive = false; };
  }, [session?.user.id]);

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(''); setNotice('');
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') || '').trim().toLowerCase();
    const password = String(form.get('password') || '');
    try {
      if (mode === 'login') {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
      } else if (mode === 'signup') {
        const name = String(form.get('name') || '').trim();
        const username = String(form.get('username') || '').trim().toLowerCase();
        const confirmation = String(form.get('confirmation') || '');
        if (!name || !username || !email || !password || !confirmation) {
          throw new Error('Preencha todos os campos obrigatórios.');
        }
        if (password.length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.');
        if (password !== confirmation) throw new Error('As senhas não coincidem.');
        const { data: available, error: usernameError } = await supabase.rpc('is_username_available', { candidate: username });
        if (usernameError) throw usernameError;
        if (!available) throw new Error('Esse nome de usuário já está em uso ou é inválido.');
        const { error: authError } = await supabase.auth.signUp({
          email, password,
          options: { data: { name, username } },
        });
        if (authError) throw authError;
        setNotice('Cadastro recebido! Confira seu e-mail para confirmar a conta, se a confirmação estiver habilitada.');
        setMode('login');
      } else {
        const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        });
        if (recoveryError) throw recoveryError;
        setNotice('Se esse e-mail estiver cadastrado, você receberá as instruções de recuperação.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível concluir a solicitação.');
    } finally {
      setBusy(false);
    }
  };

  const uploadAvatar = async (file?: File) => {
    if (!supabase || !session?.user || !profile || !file) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Selecione um arquivo de imagem.');
      if (file.size > 5 * 1024 * 1024) throw new Error('A imagem deve ter no máximo 5 MB.');
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${session.user.id}/avatar-${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, file, {
        cacheControl: '3600', upsert: false, contentType: file.type,
      });
      if (uploadError) throw uploadError;
      const { data: publicUrl } = supabase.storage.from('avatars').getPublicUrl(path);
      const { data, error: updateError } = await supabase
        .from('profiles')
        .update({ avatar_url: publicUrl.publicUrl })
        .eq('id', session.user.id)
        .select('id,name,username,avatar_url,bio,role,created_at,updated_at')
        .single();
      if (updateError) throw updateError;
      setProfile(data as Profile);
      setNotice('Foto de perfil atualizada e sincronizada.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível enviar a foto.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null); setProfile(null);
  };

  if (!isSupabaseConfigured) {
    return <main className="setup-screen"><div className="brand">Brilha<span>✦</span></div><section className="auth-card"><h1>Conecte o Brilha ao Supabase</h1><p>Esta versão não usa contas ou publicações fictícias. Para ativar login e perfis, configure <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> no ambiente de prévia.</p><p className="muted">A chave anon/public é apropriada para o frontend com RLS habilitada. Nunca coloque a chave service_role no navegador.</p></section></main>;
  }

  if (loading) return <main className="setup-screen"><div className="brand">Brilha<span>✦</span></div><div className="loader">Preparando seu espaço...</div></main>;

  if (!session) {
    return <main className="auth-screen">
      <div className="brand">Brilha<span>✦</span></div>
      <p className="tagline">Conecte-se • compartilhe • brilhe</p>
      <section className="auth-card">
        <h1>{mode === 'login' ? 'Que bom ter você de volta!' : mode === 'signup' ? 'Crie sua conta' : 'Recuperar senha'}</h1>
        <p className="muted">{mode === 'login' ? 'Entre para continuar sua jornada.' : mode === 'signup' ? 'Seu espaço para ser você.' : 'Enviaremos instruções para seu e-mail.'}</p>
        <form onSubmit={submitAuth}>
          {mode === 'signup' && <>
            <label>Nome<input name="name" autoComplete="name" maxLength={60} required placeholder="Como quer ser chamado(a)?" /></label>
            <label>Nome de usuário<input name="username" autoComplete="username" minLength={3} maxLength={30} pattern="[a-zA-Z0-9_.]+" required placeholder="seuusuario" /></label>
          </>}
          <label>E-mail<input name="email" type="email" autoComplete="email" required placeholder="voce@email.com" /></label>
          {mode !== 'recovery' && <label>Senha<div className="password-field"><input name="password" type={showPassword ? 'text' : 'password'} minLength={mode === 'signup' ? 8 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required placeholder="Sua senha" /><button type="button" className="text-button" onClick={() => setShowPassword(v => !v)}>{showPassword ? 'Ocultar' : 'Mostrar'}</button></div></label>}
          {mode === 'signup' && <label>Confirmar senha<input name="confirmation" type="password" minLength={8} autoComplete="new-password" required placeholder="Digite a senha novamente" /></label>}
          {error && <p className="error" role="alert">{error}</p>}
          {notice && <p className="notice" role="status">{notice}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Aguarde...' : mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Enviar instruções'}</button>
        </form>
        <div className="auth-links">
          {mode === 'login' && <><button onClick={() => {setMode('recovery');setError('');setNotice('');}}>Esqueci minha senha</button><button onClick={() => {setMode('signup');setError('');setNotice('');}}>Criar minha conta</button></>}
          {mode !== 'login' && <button onClick={() => {setMode('login');setError('');setNotice('');}}>Voltar para entrar</button>}
        </div>
      </section>
      <p className="footnote">Um espaço de acolhimento, diversidade e conexão.</p>
    </main>;
  }

  return <main className="home-screen">
    <header className="home-header"><div className="brand">Brilha<span>✦</span></div><button className="logout" onClick={signOut}>Sair</button></header>
    <section className="profile-card">
      <div className="avatar-wrap">{profile?.avatar_url ? <img src={profile.avatar_url} alt="Sua foto de perfil" /> : <div className="avatar-fallback">{profile?.name?.slice(0,1).toUpperCase() || 'B'}</div>}</div>
      <h1>{profile?.name || 'Seu perfil'}</h1>
      <p className="username">@{profile?.username || 'usuario'}</p>
      <p className="muted">Seu perfil está conectado ao Supabase.</p>
      <label className="upload-button">Atualizar foto de perfil<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => void uploadAvatar(e.target.files?.[0])} /></label>
      {busy && <p className="muted">Sincronizando...</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
    </section>
  </main>;
}