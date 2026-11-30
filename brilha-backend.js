/* Brilha backend — Supabase Auth + profiles.
 * This file contains only the public project URL and publishable key.
 * Never place a service_role/secret key in browser code.
 */
(function () {
  const URL = 'https://lskpfpuzzslzygeyflaf.supabase.co';
  const PUBLISHABLE_KEY = 'sb_publishable_ANIPg7VGY5AOmh2Y4jkVIw_9pZRR82j';
  if (!window.supabase?.createClient) {
    window.BrilhaBackend = { ready: false, error: 'SDK do Supabase não carregou.' };
    return;
  }
  const client = window.supabase.createClient(URL, PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const mapProfile = (row, authEmail = '') => ({
    id: row.id, email: row.id, authEmail, name: row.display_name || row.username || 'Brilhou',
    username: row.username || '', bio: row.bio || '', photo: row.avatar_url || '',
    followersCount: 0, followingCount: 0
  });
  async function getProfiles() {
    const { data, error } = await client.from('profiles')
      .select('id,username,display_name,bio,avatar_url').order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }
  async function getProfile(user) {
    const { data, error } = await client.from('profiles')
      .select('id,username,display_name,bio,avatar_url')
      .eq('id', user.id).single();
    if (error) throw error;
    return mapProfile(data, user.email || '');
  }
  async function loadCommunity(user) {
    const rows = await getProfiles();
    const profiles = rows.map(row => mapProfile(row, row.id));
    const own = await getProfile(user);
    const index = profiles.findIndex(p => p.id === own.id);
    if (index >= 0) profiles[index] = own; else profiles.unshift(own);
    return { own, profiles };
  }
  async function saveProfile(userId, changes) {
    const payload = {
      display_name: changes.name,
      username: changes.username || null,
      bio: changes.bio || '',
      updated_at: new Date().toISOString()
    };
    const { data, error } = await client.from('profiles').update(payload)
      .eq('id', userId)
      .select('id,username,display_name,bio,avatar_url').single();
    if (error) throw error;
    return mapProfile(data);
  }
  window.BrilhaBackend = {
    ready: true, client, mapProfile, loadCommunity, getProfile, saveProfile,
    signIn: (email, password) => client.auth.signInWithPassword({ email, password }),
    signUp: (email, password, name, username) => client.auth.signUp({
      email, password, options: { data: { display_name: name, username } }
    }),
    signOut: () => client.auth.signOut(),
    getSession: () => client.auth.getSession(),
    onAuthStateChange: callback => client.auth.onAuthStateChange(callback)
  };
})();