import { supabase } from './supabase';

export async function fetchUserProfile(userId) {
  if (!userId) return null;
  const { data, error } = await supabase
    .from('crm_users')
    .select('id, name, email, role, avatar_url, phone, personal_phone, personal_email, job_title, bio, timezone, date_of_birth, blood_group, city, state, pincode')
    .eq('id', userId)
    .single();

  if (error) throw error;
  return data;
}

export async function updateUserAvatar(userId, avatarUrl) {
  if (!userId) throw new Error('User ID is required');
  const { data, error } = await supabase
    .from('crm_users')
    .update({ avatar_url: avatarUrl || null })
    .eq('id', userId)
    .select('id, avatar_url')
    .single();

  if (error) throw error;
  return data;
}

export async function updateUserProfile(userId, updates) {
  if (!userId) throw new Error('User ID is required');
  const payload = {
    name: updates.name?.trim() || '',
    phone: updates.phone?.trim() || null,
    personal_phone: updates.personal_phone?.trim() || null,
    personal_email: updates.personal_email?.trim() || null,
    job_title: updates.job_title?.trim() || null,
    bio: updates.bio?.trim().slice(0, 200) || null,
    timezone: updates.timezone?.trim() || null,
    date_of_birth: updates.date_of_birth?.trim() || null,
    blood_group: updates.blood_group?.trim() || null,
    city: updates.city?.trim() || null,
    state: updates.state?.trim() || null,
    pincode: updates.pincode?.trim() || null,
    avatar_url: updates.avatar_url || null
  };

  const { data, error } = await supabase
    .from('crm_users')
    .update(payload)
    .eq('id', userId)
    .select('id, name, email, role, avatar_url, phone, personal_phone, personal_email, job_title, bio, timezone, date_of_birth, blood_group, city, state, pincode')
    .single();

  if (error) throw error;
  return data;
}
