import { useState, useEffect, useRef, useMemo } from 'react';
import { X, AlertCircle, Search, User, Check, CalendarClock } from 'lucide-react';
import { createFollowUp } from '../../lib/followups';
import { supabase } from '../../lib/supabase';
import { getActiveCompanyId } from '../../lib/tenant';
import CustomDateTimePicker from './CustomDateTimePicker';

export default function ScheduleFollowUpModal({
  isOpen,
  onClose,
  lead,
  availableLeads = [],
  currentUser,
  initialDueDate = '',
  onSuccess
}) {
  const [selectedLead, setSelectedLead] = useState(lead || null);
  const [leadSearchQuery, setLeadSearchQuery] = useState(lead?.name || '');
  const [customLeadPhone, setCustomLeadPhone] = useState(lead?.phone || '');
  const [remoteLeadResults, setRemoteLeadResults] = useState([]);
  const [isSearchingLeads, setIsSearchingLeads] = useState(false);
  const [isLeadMenuOpen, setIsLeadMenuOpen] = useState(false);
  const leadPickerRef = useRef(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState(initialDueDate || '');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form state cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedLead(lead || null);
    setLeadSearchQuery(lead?.name || '');
    setCustomLeadPhone(lead?.phone || '');
    setTitle('');
    setDescription('');
    setDueDate(initialDueDate || '');
    setError('');
    setIsLeadMenuOpen(false);
    setRemoteLeadResults([]);
  }, [isOpen, lead, initialDueDate]);

  // Close searchable lead dropdown on outside click
  useEffect(() => {
    if (!isLeadMenuOpen) return;
    const handleOutside = (e) => {
      if (leadPickerRef.current && !leadPickerRef.current.contains(e.target)) {
        setIsLeadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isLeadMenuOpen]);

  // Debounced Supabase lead search when picking a lead (when no fixed lead prop was passed)
  useEffect(() => {
    if (!isOpen || lead || selectedLead) return;
    const companyId = getActiveCompanyId() || currentUser?.company_id;
    if (!companyId) return;

    const q = leadSearchQuery.trim();
    if (!isLeadMenuOpen && !q) return;

    let isMounted = true;
    const timer = setTimeout(async () => {
      setIsSearchingLeads(true);
      try {
        let query = supabase
          .from('leads')
          .select('id, name, phone, email')
          .eq('company_id', companyId)
          .order('created_at', { ascending: false })
          .limit(20);

        if (q) {
          const escaped = q.replace(/[%_,]/g, '').trim();
          if (escaped) {
            query = query.or(`name.ilike.%${escaped}%,phone.ilike.%${escaped}%,email.ilike.%${escaped}%`);
          }
        }

        const { data, error: fetchErr } = await query;
        if (isMounted && !fetchErr && Array.isArray(data)) {
          setRemoteLeadResults(data);
        }
      } catch (err) {
        console.warn('Error searching leads for follow-up:', err);
      } finally {
        if (isMounted) setIsSearchingLeads(false);
      }
    }, q ? 200 : 0);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [isOpen, lead, selectedLead, leadSearchQuery, isLeadMenuOpen, currentUser?.company_id]);

  // Merge local availableLeads + remoteLeadResults, deduplicated and filtered
  const filteredLeads = useMemo(() => {
    const q = leadSearchQuery.trim().toLowerCase();
    const seen = new Set();
    const merged = [];

    [...remoteLeadResults, ...(Array.isArray(availableLeads) ? availableLeads : [])].forEach((item) => {
      if (!item?.id || seen.has(item.id)) return;
      seen.add(item.id);
      if (q) {
        const matches =
          (item.name || '').toLowerCase().includes(q) ||
          (item.phone || '').toLowerCase().includes(q) ||
          (item.email || '').toLowerCase().includes(q);
        if (!matches) return;
      }
      merged.push(item);
    });

    return merged.slice(0, 25);
  }, [availableLeads, remoteLeadResults, leadSearchQuery]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Follow-up Title is required.');
      return;
    }
    if (!dueDate) {
      setError('Please select a Due Date & Time.');
      return;
    }

    const targetLead = lead || selectedLead;
    const finalLeadName = targetLead?.name || leadSearchQuery.trim() || 'General Follow-up';
    const finalLeadPhone = targetLead?.phone || customLeadPhone.trim() || '';
    const finalLeadEmail = targetLead?.email || '';

    setIsSubmitting(true);
    try {
      const created = await createFollowUp({
        leadId: targetLead?.id || null,
        leadName: finalLeadName,
        leadPhone: finalLeadPhone,
        leadEmail: finalLeadEmail,
        title: title.trim(),
        description: description.trim(),
        dueDate,
        userName: currentUser?.name || 'Sales Rep'
      });
      if (onSuccess) onSuccess(created);
      onClose();
    } catch (err) {
      console.error('Failed to create follow-up:', err);
      setError('Failed to schedule follow-up. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="lead-modal-backdrop" style={{ zIndex: 10050 }} onClick={onClose}>
      <div
        className="schedule-followup-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="schedule-followup-header">
          <div className="schedule-followup-header-text">
            <h3 className="schedule-followup-title">Schedule Follow-up</h3>
            {lead ? (
              <p className="schedule-followup-lead-badge">
                For: <strong>{lead.name}</strong> {lead.phone ? `(${lead.phone})` : ''}
              </p>
            ) : (
              <p className="schedule-followup-lead-badge">
                Pick a lead or type a standalone reminder contact
              </p>
            )}
          </div>
          <button
            type="button"
            className="schedule-followup-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="schedule-followup-form">
          {error && (
            <div className="schedule-followup-error">
              <AlertCircle size={14} />
              <span>{error}</span>
            </div>
          )}

          {/* Live Searchable Lead Picker (if no fixed lead prop was passed) */}
          {!lead && (
            <div className="schedule-followup-field" ref={leadPickerRef}>
              <label className="schedule-followup-label">
                Associated Lead <span className="schedule-followup-optional">(Optional)</span>
              </label>

              {selectedLead ? (
                <div className="schedule-lead-selected-chip">
                  <div className="schedule-lead-selected-info">
                    <User size={14} strokeWidth={2} />
                    <span className="schedule-lead-selected-name">{selectedLead.name}</span>
                    {selectedLead.phone && (
                      <span className="schedule-lead-selected-phone">{selectedLead.phone}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="schedule-lead-clear-btn"
                    onClick={() => {
                      setSelectedLead(null);
                      setLeadSearchQuery('');
                      setCustomLeadPhone('');
                      setIsLeadMenuOpen(true);
                    }}
                    title="Change lead"
                    aria-label="Clear selected lead"
                  >
                    <X size={13} strokeWidth={2.2} />
                  </button>
                </div>
              ) : (
                <div className="schedule-lead-search-wrap">
                  <Search size={14} strokeWidth={1.9} className="schedule-lead-search-icon" />
                  <input
                    type="text"
                    className="schedule-followup-input schedule-lead-search-input"
                    placeholder="Search lead by name or phone (or type contact)..."
                    value={leadSearchQuery}
                    onFocus={() => setIsLeadMenuOpen(true)}
                    onChange={(e) => {
                      setLeadSearchQuery(e.target.value);
                      setIsLeadMenuOpen(true);
                    }}
                  />
                  {leadSearchQuery && (
                    <button
                      type="button"
                      className="schedule-lead-input-clear"
                      onClick={() => {
                        setLeadSearchQuery('');
                        setIsLeadMenuOpen(true);
                      }}
                      aria-label="Clear search"
                    >
                      <X size={13} strokeWidth={2} />
                    </button>
                  )}

                  {isLeadMenuOpen && (
                    <div className="schedule-lead-search-dropdown" role="listbox">
                      {isSearchingLeads && filteredLeads.length === 0 ? (
                        <div className="schedule-lead-search-empty">Searching leads...</div>
                      ) : filteredLeads.length > 0 ? (
                        filteredLeads.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            className="schedule-lead-search-item"
                            onClick={() => {
                              setSelectedLead(item);
                              setLeadSearchQuery(item.name || '');
                              setCustomLeadPhone(item.phone || '');
                              setIsLeadMenuOpen(false);
                            }}
                          >
                            <div className="schedule-lead-search-item-main">
                              <span className="schedule-lead-search-name">{item.name || 'Unnamed Lead'}</span>
                              {item.phone && (
                                <span className="schedule-lead-search-meta">{item.phone}</span>
                              )}
                            </div>
                            <Check size={13} strokeWidth={2.2} className="schedule-lead-search-pick-icon" />
                          </button>
                        ))
                      ) : (
                        <div className="schedule-lead-search-empty">
                          {leadSearchQuery.trim()
                            ? `No matching lead — will save as "${leadSearchQuery.trim()}"`
                            : 'Type to search leads or enter a contact name'}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {!selectedLead && leadSearchQuery.trim() && (
                <input
                  type="text"
                  className="schedule-followup-input schedule-followup-phone-input"
                  placeholder="Phone number (optional)"
                  value={customLeadPhone}
                  onChange={(e) => setCustomLeadPhone(e.target.value)}
                />
              )}
            </div>
          )}

          {/* Title */}
          <div className="schedule-followup-field">
            <label className="schedule-followup-label">
              Follow-up Title <span className="required-star">*</span>
            </label>
            <input
              type="text"
              className="schedule-followup-input"
              placeholder="e.g. Call back about pricing"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError('');
              }}
              autoFocus
            />
          </div>

          {/* Description */}
          <div className="schedule-followup-field">
            <label className="schedule-followup-label">Description</label>
            <textarea
              className="schedule-followup-textarea"
              placeholder="Follow-up notes or context"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {/* Due Date & Time */}
          <div className="schedule-followup-field">
            <label className="schedule-followup-label">
              Due Date &amp; Time <span className="required-star">*</span>
            </label>
            <CustomDateTimePicker
              value={dueDate}
              onChange={(val) => {
                setDueDate(val);
                if (error) setError('');
              }}
              placeholder="Select date & time..."
            />
          </div>

          {/* Footer with Schedule button */}
          <div className="schedule-followup-footer">
            <button
              type="button"
              className="schedule-followup-cancel-btn"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="schedule-followup-submit-btn"
              disabled={isSubmitting}
            >
              <CalendarClock size={14} strokeWidth={2} />
              <span>{isSubmitting ? 'Scheduling...' : 'Schedule'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
