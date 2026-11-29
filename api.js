// Connection between the front end and Supabase.
// The publishable (anon) key is safe in the browser ONLY because row-level security is on.
// Never put the service_role key in this file.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.0/+esm';

const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'YOUR-PUBLISHABLE-KEY';

// Tell the page whether the keys were filled in, so it can say what is missing.
window.careerKeysSet = !SUPABASE_URL.includes('YOUR-PROJECT-REF') && !SUPABASE_PUBLISHABLE_KEY.includes('YOUR-PUBLISHABLE-KEY');

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true }
});

async function requireUser() {
  const { data, error } = await sb.auth.getUser();
  if (error || !data?.user) throw new Error('Not signed in');
  return data.user;
}

// Every method returns data or throws. The front end shows a message or "Not available".
window.careerApi = {
  async session() {
    const { data } = await sb.auth.getSession();
    return data.session ? { email: data.session.user.email } : null;
  },

  async signIn(email, password) {
    let res = await sb.auth.signInWithPassword({ email, password });
    if (res.error) {
      // New address: create the account.
      res = await sb.auth.signUp({ email, password });
      if (res.error) throw new Error(res.error.message);
      if (!res.data.session) throw new Error('Account created. Check your email to confirm, then sign in.');
    }
    return { email };
  },

  async signOut() { await sb.auth.signOut(); },

  async listClubs() {
    const { data, error } = await sb.from('clubs')
      .select('club_id, club_name, league, country, squad_size').order('club_name');
    if (error) throw error;
    return data;
  },

  async listCareers() {
    await requireUser();
    const { data, error } = await sb.from('careers')
      .select('id, name, manager, season, club_name, club_id, updated_at')
      .is('deleted_at', null).order('updated_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async createCareer({ club, name, manager, season }) {
    const user = await requireUser();
    if (!club) throw new Error('Choose a club first');

    const { data: career, error: e1 } = await sb.from('careers')
      .insert({ user_id: user.id, name, manager, season, club_id: club.club_id, club_name: club.club_name })
      .select().single();
    if (e1) throw e1;

    // Starting squad: database players whose current club is this club. Unattached players are excluded (D5).
    const { data: players, error: e2 } = await sb.from('players')
      .select('player_id, name, positions').eq('club_id', club.club_id);
    if (e2) throw e2;

    if (players.length) {
      const rows = players.map(p => ({
        user_id: user.id, career_id: career.id, player_id: p.player_id,
        name: p.name, positions: p.positions
      }));
      const { error: e3 } = await sb.from('career_players').insert(rows);
      if (e3) throw e3;
    }
    return career;
  },

  async deleteCareer(id) {
    const { error } = await sb.from('careers').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
    return true;
  },

  // academy = true returns the Academy list; false returns the first-team squad.
  async listSquad(careerId, academy = false) {
    await requireUser();
    const { data, error } = await sb.from('career_players')
      .select('id, name, positions, preferred_foot, weak_foot, is_academy, loaned_out')
      .eq('career_id', careerId).eq('is_academy', academy).order('name');
    if (error) throw error;
    return data;
  },

  // Search the shared player database by name. Returns a flat list.
  async searchPlayers(query) {
    const { data, error } = await sb.from('players')
      .select('player_id, name, positions, clubs(club_name)')
      .ilike('name', `%${query}%`).order('name').limit(30);
    if (error) throw error;
    return data.map(p => ({ player_id: p.player_id, name: p.name, positions: p.positions, club_name: p.clubs ? p.clubs.club_name : null }));
  },

  // Add a database player to a career's squad. Adding the same player twice does nothing.
  async addPlayer(careerId, p, academy = false) {
    await requireUser();
    const { error } = await sb.from('career_players').upsert(
      { career_id: careerId, player_id: p.player_id, name: p.name, positions: p.positions || [], is_academy: academy },
      { onConflict: 'career_id,player_id', ignoreDuplicates: true });
    if (error) throw error;
    return true;
  },

  // Create a player who is not in the database (an academy graduate). Saved to this career and this user only.
  async createPlayer(careerId, d) {
    const user = await requireUser();
    const { data: career, error: e0 } = await sb.from('careers').select('club_id').eq('id', careerId).single();
    if (e0) throw e0;

    const { data: cp, error: e1 } = await sb.from('custom_players').insert({
      user_id: user.id, name: d.name, nationality: d.nationality || null, dob: d.dob || null,
      positions: d.positions, academy_club_id: career.club_id
    }).select('id').single();
    if (e1) throw e1;

    const { error: e2 } = await sb.from('career_players').insert({
      user_id: user.id, career_id: careerId, custom_player_id: cp.id, name: d.name,
      positions: d.positions, preferred_foot: d.preferred_foot, weak_foot: d.weak_foot,
      is_academy: true, academy_club_id: career.club_id
    });
    if (e2) throw e2;
    return true;
  },

  // Per-career flags. Each one is saved on change.
  async setAcademy(rowId, flag) {
    const { error } = await sb.from('career_players').update({ is_academy: flag }).eq('id', rowId);
    if (error) throw error;
    return true;
  },

  async setLoaned(rowId, flag) {
    const { error } = await sb.from('career_players').update({ loaned_out: flag }).eq('id', rowId);
    if (error) throw error;
    return true;
  },

  // Writes happen at once, so there is nothing to flush.
  async save() { await requireUser(); return true; },

  async saveSettings(settings) {
    const user = await requireUser();
    const { error } = await sb.from('user_settings').upsert({ user_id: user.id, settings });
    if (error) throw error;
    return true;
  }
};

window.dispatchEvent(new Event('careerapi-ready'));
