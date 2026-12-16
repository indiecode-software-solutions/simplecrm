import { supabase } from './supabase';

const TABLE = 'user_message_templates';

export async function fetchMessageTemplates(userId, companyId) {
  if (!userId || !companyId) return [];
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function createMessageTemplate({ userId, companyId, channel, name, subject, body }) {
  const payload = {
    user_id: userId,
    company_id: companyId,
    channel,
    name: name.trim(),
    subject: channel === 'email' ? (subject || '').trim() : null,
    body: body.trim(),
    updated_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from(TABLE)
    .insert(payload)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function updateMessageTemplate(id, { name, subject, body, channel }) {
  const payload = {
    name: name.trim(),
    subject: channel === 'email' ? (subject || '').trim() : null,
    body: body.trim(),
    updated_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from(TABLE)
    .update(payload)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function deleteMessageTemplate(id) {
  const { error } = await supabase
    .from(TABLE)
    .delete()
    .eq('id', id);

  if (error) throw error;
}
