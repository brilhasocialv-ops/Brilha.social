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
    const [rows, own, feed] = await Promise.all([getProfiles(), getProfile(user), loadFeed(user.id)]);
    const profiles = rows.map(row => mapProfile(row, row.id));
    const index = profiles.findIndex(p => p.id === own.id);
    if (index >= 0) profiles[index] = own; else profiles.unshift(own);
    return { own, profiles, ...feed };
  }
  async function uploadAvatar(file, userId) {
    const extension = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = userId + '/avatar-' + Date.now() + '.' + extension;
    const { error: uploadError } = await client.storage.from('brilha-avatars')
      .upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg', cacheControl: '3600' });
    if (uploadError) throw uploadError;
    const { data } = client.storage.from('brilha-avatars').getPublicUrl(path);
    const { error: updateError } = await client.from('profiles')
      .update({ avatar_url: data.publicUrl, updated_at: new Date().toISOString() }).eq('id', userId);
    if (updateError) throw updateError;
    return data.publicUrl;
  }
  async function uploadMedia(dataUrl, userId, folder) {
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const extension = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg';
    const path = userId + '/' + folder + '/' + crypto.randomUUID() + '.' + extension;
    const { error } = await client.storage.from('brilha-media').upload(path, blob, {
      contentType: blob.type || 'image/jpeg', upsert: false, cacheControl: '3600'
    });
    if (error) throw error;
    return client.storage.from('brilha-media').getPublicUrl(path).data.publicUrl;
  }
  async function loadFeed(currentUserId) {
    const [profileRows, postResult, storyResult, likeResult, commentResult] = await Promise.all([
      getProfiles(),
      client.from('posts').select('id,user_id,image_url,caption,created_at').order('created_at', { ascending: false }),
      client.from('stories').select('id,user_id,image_url,video_url,caption,created_at,expires_at').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
      client.from('likes').select('user_id,post_id'),
      client.from('comments').select('id,post_id,user_id,body,created_at').order('created_at', { ascending: true })
    ]);
    for (const result of [postResult, storyResult, likeResult, commentResult]) if (result.error) throw result.error;
    const people = new Map(profileRows.map(row => [row.id, mapProfile(row)]));
    const commentsByPost = new Map();
    (commentResult.data || []).forEach(row => {
      const person = people.get(row.user_id);
      const list = commentsByPost.get(row.post_id) || [];
      list.push({ id: row.id, userId: row.user_id, name: person?.name || 'Brilhou', text: row.body, createdAt: row.created_at });
      commentsByPost.set(row.post_id, list);
    });
    const posts = (postResult.data || []).map(row => {
      const person = people.get(row.user_id);
      const likes = (likeResult.data || []).filter(like => like.post_id === row.id);
      return { id: row.id, email: row.user_id, author: person?.name || 'Brilhou', type: 'photo',
        image: row.image_url, text: row.caption || '', when: new Date(row.created_at).toLocaleString('pt-BR'),
        count: likes.length, comments: commentsByPost.get(row.id) || [] };
    });
    const stories = (storyResult.data || []).map(row => {
      const person = people.get(row.user_id);
      return { id: row.id, email: row.user_id, author: person?.name || 'Brilhou', type: 'story',
        image: row.image_url, video: row.video_url, text: row.caption || '',
        when: new Date(row.created_at).toLocaleString('pt-BR'), expiresAt: new Date(row.expires_at).getTime(),
        count: 0, comments: [], storyLikes: [] };
    });
    return { posts, stories, likes: likeResult.data || [], likedPostIds: (likeResult.data || []).filter(like => like.user_id === currentUserId).map(like => like.post_id) };
  }
  async function createPost(userId, imageData, caption) {
    if (!imageData) throw new Error('Selecione uma foto para publicar.');
    const imageUrl = await uploadMedia(imageData, userId, 'posts');
    const { data, error } = await client.from('posts')
      .insert({ user_id: userId, image_url: imageUrl, caption: caption || '' })
      .select('id,user_id,image_url,caption,created_at').single();
    if (error) throw error;
    return data;
  }
  async function createStory(userId, mediaData, caption, isVideo) {
    if (!mediaData) throw new Error('Adicione uma foto ou vídeo ao story.');
    const mediaUrl = await uploadMedia(mediaData, userId, 'stories');
    const payload = { user_id: userId, caption: caption || '' };
    if (isVideo) payload.video_url = mediaUrl; else payload.image_url = mediaUrl;
    const { data, error } = await client.from('stories').insert(payload)
      .select('id,user_id,image_url,video_url,caption,created_at,expires_at').single();
    if (error) throw error;
    return data;
  }
  async function toggleLike(userId, postId) {
    const { data, error } = await client.from('likes').select('user_id').eq('user_id', userId).eq('post_id', postId).maybeSingle();
    if (error) throw error;
    if (data) {
      const result = await client.from('likes').delete().eq('user_id', userId).eq('post_id', postId);
      if (result.error) throw result.error;
      return false;
    }
    const result = await client.from('likes').insert({ user_id: userId, post_id: postId });
    if (result.error) throw result.error;
    return true;
  }
  async function addComment(userId, postId, body) {
    const { data, error } = await client.from('comments').insert({ user_id: userId, post_id: postId, body })
      .select('id,post_id,user_id,body,created_at').single();
    if (error) throw error;
    return data;
  }
  async function deletePost(userId, postId) {
    const { data, error: readError } = await client.from('posts').select('image_url').eq('id', postId).eq('user_id', userId).single();
    if (readError) throw readError;
    const { error } = await client.from('posts').delete().eq('id', postId).eq('user_id', userId);
    if (error) throw error;
    const marker = '/brilha-media/';
    const index = data.image_url.indexOf(marker);
    if (index >= 0) await client.storage.from('brilha-media').remove([decodeURIComponent(data.image_url.slice(index + marker.length))]);
  }
  async function deleteStory(userId, storyId) {
    const { data, error: readError } = await client.from('stories').select('image_url,video_url').eq('id', storyId).eq('user_id', userId).single();
    if (readError) throw readError;
    const { error } = await client.from('stories').delete().eq('id', storyId).eq('user_id', userId);
    if (error) throw error;
    for (const url of [data.image_url, data.video_url].filter(Boolean)) {
      const marker = '/brilha-media/';
      const index = url.indexOf(marker);
      if (index >= 0) await client.storage.from('brilha-media').remove([decodeURIComponent(url.slice(index + marker.length))]);
    }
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
    ready: true, client, mapProfile, loadCommunity, getProfile, saveProfile, uploadAvatar,
    createPost, createStory, toggleLike, addComment, deletePost, deleteStory,
    signIn: (email, password) => client.auth.signInWithPassword({ email, password }),
    signUp: (email, password, name, username) => client.auth.signUp({
      email, password, options: { data: { display_name: name, username } }
    }),
    signOut: () => client.auth.signOut(),
    getSession: () => client.auth.getSession(),
    onAuthStateChange: callback => client.auth.onAuthStateChange(callback)
  };
})();