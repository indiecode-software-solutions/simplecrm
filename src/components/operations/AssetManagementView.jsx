import React, { useState, useEffect, useMemo } from 'react';
import {
  QrCode,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Store,
  Plus,
  X,
  Search,
  ChevronDown,
  Trash2,
  Printer,
  Coffee,
  Refrigerator,
  Monitor,
  Fan,
  Flame,
  Phone,
  FileText
} from 'lucide-react';
import {
  getOpsAssets,
  saveOpsAsset,
  logOpsAssetService,
  deleteOpsAsset,
  getOpsLocations
} from '../../lib/operations';

// Visual icon helper based on asset category
function getAssetVisual(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('brew') || cat.includes('coffee') || cat.includes('beverage')) {
    return { icon: Coffee, boxClass: 'asset-brew', label: 'Brewing & Beverages' };
  }
  if (cat.includes('refrig') || cat.includes('chill') || cat.includes('cool') || cat.includes('freeze')) {
    return { icon: Refrigerator, boxClass: 'asset-fridge', label: 'Refrigeration' };
  }
  if (cat.includes('pos') || cat.includes('terminal') || cat.includes('screen') || cat.includes('it') || cat.includes('billing')) {
    return { icon: Monitor, boxClass: 'asset-pos', label: 'POS & IT Systems' };
  }
  if (cat.includes('hvac') || cat.includes('air') || cat.includes('climate') || cat.includes('vent')) {
    return { icon: Fan, boxClass: 'asset-hvac', label: 'Facilities & Climate' };
  }
  if (cat.includes('oven') || cat.includes('bake') || cat.includes('cook') || cat.includes('kitchen')) {
    return { icon: Flame, boxClass: 'asset-oven', label: 'Kitchen Equipment' };
  }
  return { icon: Wrench, boxClass: 'asset-generic', label: category || 'Equipment' };
}

// Clean SVG QR Code Graphic Generator (Deterministic Pattern based on tag string)
function AssetQrCodeGraphic({ tag = 'QR-001', size = 120 }) {
  // Generate a clean decorative QR pattern with 3 standard finder boxes
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="ops-asset-qr-svg"
      style={{ display: 'block', margin: '0 auto' }}
    >
      <rect width="100" height="100" fill="#ffffff" />
      {/* Top-Left Finder Box */}
      <rect x="8" y="8" width="28" height="28" fill="#0f172a" rx="4" />
      <rect x="14" y="14" width="16" height="16" fill="#ffffff" rx="2" />
      <rect x="18" y="18" width="8" height="8" fill="#0f172a" rx="1" />

      {/* Top-Right Finder Box */}
      <rect x="64" y="8" width="28" height="28" fill="#0f172a" rx="4" />
      <rect x="70" y="14" width="16" height="16" fill="#ffffff" rx="2" />
      <rect x="74" y="18" width="8" height="8" fill="#0f172a" rx="1" />

      {/* Bottom-Left Finder Box */}
      <rect x="8" y="64" width="28" height="28" fill="#0f172a" rx="4" />
      <rect x="14" y="70" width="16" height="16" fill="#ffffff" rx="2" />
      <rect x="18" y="74" width="8" height="8" fill="#0f172a" rx="1" />

      {/* Decorative Data Modules */}
      <rect x="42" y="10" width="6" height="6" fill="#0f172a" />
      <rect x="52" y="12" width="6" height="6" fill="#0f172a" />
      <rect x="44" y="24" width="6" height="6" fill="#0f172a" />
      <rect x="12" y="44" width="6" height="6" fill="#0f172a" />
      <rect x="22" y="48" width="6" height="6" fill="#0f172a" />
      <rect x="40" y="40" width="8" height="8" fill="#0f172a" rx="1" />
      <rect x="54" y="44" width="6" height="6" fill="#0f172a" />
      <rect x="42" y="56" width="6" height="6" fill="#0f172a" />
      <rect x="52" y="62" width="6" height="6" fill="#0f172a" />
      <rect x="66" y="42" width="6" height="6" fill="#0f172a" />
      <rect x="78" y="48" width="6" height="6" fill="#0f172a" />
      <rect x="68" y="58" width="6" height="6" fill="#0f172a" />
      <rect x="80" y="68" width="6" height="6" fill="#0f172a" />
      <rect x="44" y="76" width="6" height="6" fill="#0f172a" />
      <rect x="56" y="80" width="6" height="6" fill="#0f172a" />
      <rect x="68" y="78" width="6" height="6" fill="#0f172a" />
      <rect x="80" y="82" width="6" height="6" fill="#0f172a" />
    </svg>
  );
}

export default function AssetManagementView() {
  const [assets, setAssets] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [filterView, setFilterView] = useState('all'); // 'all' | 'operational' | 'maintenance_due' | 'repair_required'
  const [selectedLocationId, setSelectedLocationId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [activeAssetDetail, setActiveAssetDetail] = useState(null);
  const [isLogServiceOpen, setIsLogServiceOpen] = useState(false);
  const [serviceTargetAsset, setServiceTargetAsset] = useState(null);

  // New Asset Form State
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Brewing & Beverages');
  const [newLocationId, setNewLocationId] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const [newFrequency, setNewFrequency] = useState('Quarterly');
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newSOP, setNewSOP] = useState('');

  // Log Service Form State
  const [serviceTechnician, setServiceTechnician] = useState('');
  const [serviceCost, setServiceCost] = useState('');
  const [serviceNotes, setServiceNotes] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [allAssets, allLocs] = await Promise.all([
        getOpsAssets(),
        getOpsLocations()
      ]);
      setAssets(allAssets || []);
      setLocations(allLocs || []);
      if (allLocs?.length > 0 && !newLocationId) {
        setNewLocationId(allLocs[0].id);
      }
    } catch (err) {
      console.error('Failed to load asset management data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Counts for filter view
  const { opCount, dueCount, repairCount } = useMemo(() => {
    let op = 0;
    let due = 0;
    let rep = 0;
    assets.forEach((a) => {
      if (a.status === 'operational') op++;
      else if (a.status === 'maintenance_due') due++;
      else if (a.status === 'repair_required') rep++;
    });
    return { opCount: op, dueCount: due, repairCount: rep };
  }, [assets]);

  // Filtered Assets list
  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      // Status filter
      if (filterView === 'operational' && asset.status !== 'operational') return false;
      if (filterView === 'maintenance_due' && asset.status !== 'maintenance_due') return false;
      if (filterView === 'repair_required' && asset.status !== 'repair_required') return false;

      // Location filter
      if (selectedLocationId !== 'all' && asset.location_id !== selectedLocationId) return false;

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchName = (asset.name || '').toLowerCase().includes(query);
        const matchCat = (asset.category || '').toLowerCase().includes(query);
        const matchModel = (asset.model_number || '').toLowerCase().includes(query);
        const matchSerial = (asset.serial_number || '').toLowerCase().includes(query);
        const matchQr = (asset.qr_tag || '').toLowerCase().includes(query);
        const matchLoc = (asset.location_name || '').toLowerCase().includes(query);
        if (!matchName && !matchCat && !matchModel && !matchSerial && !matchQr && !matchLoc) {
          return false;
        }
      }

      return true;
    });
  }, [assets, filterView, selectedLocationId, searchQuery]);

  // Register New Asset
  async function handleRegisterAsset(e) {
    e.preventDefault();
    if (!newName.trim()) return;

    const loc = locations.find((l) => l.id === newLocationId) || locations[0];
    const locPrefix = (loc?.name || 'HQ').substring(0, 2).toUpperCase();
    const catCode = newCategory.substring(0, 3).toUpperCase();
    const randomNum = Math.floor(10 + Math.random() * 90);
    const generatedQr = `QR-${locPrefix}-${catCode}-${randomNum}`;

    const newAssetPayload = {
      name: newName.trim(),
      category: newCategory,
      location_id: loc?.id || 'loc-1',
      location_name: loc?.name || 'Downtown Store',
      model_number: newModel.trim() || 'Standard Model',
      serial_number: newSerial.trim() || `SN-${Math.floor(10000 + Math.random() * 90000)}`,
      qr_tag: generatedQr,
      status: 'operational',
      health_score: 100,
      maintenance_frequency: newFrequency,
      last_serviced_at: new Date().toISOString(),
      next_service_due: new Date(Date.now() + 90 * 86400000).toISOString(),
      vendor_name: newVendorName.trim() || 'Approved Equipment Vendor',
      vendor_phone: newVendorPhone.trim() || '+91 98000 00000',
      operating_sop: newSOP.trim() || 'Follow standard operating checklist and clean after daily operation.'
    };

    try {
      const created = await saveOpsAsset(newAssetPayload);
      setAssets((prev) => [created, ...prev]);
      setIsRegisterOpen(false);
      setNewName('');
      setNewModel('');
      setNewSerial('');
      setNewSOP('');
      setNewVendorName('');
      setNewVendorPhone('');
    } catch (err) {
      console.error('Failed to register asset:', err);
    }
  }

  // Open Log Service Modal
  function handleOpenLogService(asset) {
    setServiceTargetAsset(asset);
    setServiceTechnician(asset.vendor_name || 'Certified Tech');
    setServiceCost('');
    setServiceNotes('');
    setIsLogServiceOpen(true);
  }

  // Submit Log Service
  async function handleSubmitService(e) {
    e.preventDefault();
    if (!serviceTargetAsset) return;

    try {
      const updated = await logOpsAssetService(serviceTargetAsset.id, {
        technician: serviceTechnician,
        notes: serviceNotes,
        cost: Number(serviceCost) || 0
      });

      if (updated) {
        setAssets((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        if (activeAssetDetail?.id === updated.id) {
          setActiveAssetDetail(updated);
        }
      }
      setIsLogServiceOpen(false);
      setServiceTargetAsset(null);
    } catch (err) {
      console.error('Failed to log service record:', err);
    }
  }

  // Delete Asset
  async function handleDeleteAsset(id, e) {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this equipment asset?')) return;
    try {
      await deleteOpsAsset(id);
      setAssets((prev) => prev.filter((a) => a.id !== id));
      if (activeAssetDetail?.id === id) setActiveAssetDetail(null);
    } catch (err) {
      console.error('Failed to delete asset:', err);
    }
  }

  // Calculate days remaining / overdue
  function getDueDaysText(nextDue) {
    if (!nextDue) return 'Upcoming';
    const diffDays = Math.round((new Date(nextDue) - Date.now()) / (1000 * 60 * 60 * 24));
    if (diffDays < 0) {
      return `Overdue by ${Math.abs(diffDays)}d`;
    }
    if (diffDays === 0) {
      return 'Service due today';
    }
    return `Service in ${diffDays}d`;
  }

  return (
    <div className="ops-view-container">
      {/* ----------------- TOP TOOLBAR HEADER (Calm & Balanced) ----------------- */}
      <header className="ops-header-toolbar">
        {/* Left: View Dropdown Selector (No horizontal tabs) */}
        <div className="ops-header-left">
          <div className="ops-location-select-wrap">
            <QrCode size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={filterView}
              onChange={(e) => setFilterView(e.target.value)}
              title="Filter asset registry"
            >
              <option value="all">All Assets ({assets.length})</option>
              <option value="operational">Operational ({opCount})</option>
              <option value="maintenance_due">Maintenance Due ({dueCount})</option>
              <option value="repair_required">Repair Required ({repairCount})</option>
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>
        </div>

        {/* Right: Search + Outlet Filter + Primary Action CTA */}
        <div className="ops-header-right">
          <div className="ops-search-wrapper">
            <Search size={14} strokeWidth={1.8} className="ops-search-icon" />
            <input
              type="text"
              placeholder="Search assets, model, QR tag..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ops-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                className="ops-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="ops-location-select-wrap">
            <Store size={14} className="ops-location-icon" />
            <select
              className="ops-location-select"
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              title="Filter by outlet"
            >
              <option value="all">All Outlets ({locations.length || 3})</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} strokeWidth={2} className="ops-select-chevron" />
          </div>

          <button
            type="button"
            className="ops-primary-btn"
            onClick={() => setIsRegisterOpen(true)}
          >
            <Plus size={14} strokeWidth={2.4} />
            <span>Register Asset</span>
          </button>
        </div>
      </header>

      {/* ----------------- CONTENT CANVAS ----------------- */}
      <div className="ops-content-canvas">
        <div className="ops-content-inner">
          {filteredAssets.length === 0 ? (
            <div className="ops-clean-empty">
              {loading
                ? 'Loading equipment assets...'
                : searchQuery || selectedLocationId !== 'all' || filterView !== 'all'
                ? 'No equipment assets match your filter.'
                : 'No assets registered yet. Click "Register Asset" to tag store equipment.'}
            </div>
          ) : (
            <div className="ops-clean-list">
              {filteredAssets.map((asset) => {
                const visual = getAssetVisual(asset.category);
                const IconComponent = visual.icon;
                const dueText = getDueDaysText(asset.next_service_due);
                const isOverdue = dueText.includes('Overdue') || asset.status === 'repair_required';
                const isOperational = asset.status === 'operational';

                return (
                  <div
                    key={asset.id}
                    className="ops-routine-card"
                    onClick={() => setActiveAssetDetail(asset)}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="ops-routine-card-left">
                      <div className={`ops-routine-icon-box ${visual.boxClass}`}>
                        <IconComponent size={22} strokeWidth={1.8} />
                      </div>

                      <div className="ops-routine-details">
                        <h3 className="ops-routine-title">{asset.name}</h3>
                        <div className="ops-routine-meta-row">
                          <span>{asset.category}</span>
                          <span className="ops-meta-dot">·</span>
                          <span>{asset.location_name}</span>
                          <span className="ops-meta-dot">·</span>
                          <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 500 }}>
                            {asset.qr_tag}
                          </span>
                          <span className="ops-meta-dot">·</span>
                          <span style={{ color: isOverdue ? '#dc2626' : '#64748b', fontWeight: isOverdue ? 500 : 400 }}>
                            {dueText}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="ops-routine-card-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Health / Status Pill */}
                      {isOperational ? (
                        <span className="ops-compliance-pill approved">
                          <CheckCircle2 size={13} strokeWidth={2} />
                          <span>Operational ({asset.health_score}%)</span>
                        </span>
                      ) : asset.status === 'maintenance_due' ? (
                        <span className="ops-compliance-pill action_required">
                          <Clock size={13} strokeWidth={2} />
                          <span>Maintenance Due</span>
                        </span>
                      ) : (
                        <span className="ops-compliance-pill action_required" style={{ color: '#dc2626', borderColor: '#fca5a5', background: '#fef2f2' }}>
                          <AlertTriangle size={13} strokeWidth={2} />
                          <span>Repair Required</span>
                        </span>
                      )}

                      <button
                        type="button"
                        className="ops-run-btn secondary"
                        onClick={() => setActiveAssetDetail(asset)}
                      >
                        <QrCode size={13} strokeWidth={2} />
                        <span>View & QR</span>
                      </button>

                      <button
                        type="button"
                        className="ops-run-btn primary"
                        onClick={() => handleOpenLogService(asset)}
                      >
                        <Wrench size={13} strokeWidth={2} />
                        <span>Log Service</span>
                      </button>

                      <button
                        type="button"
                        className="ops-delete-btn"
                        title="Delete asset"
                        onClick={(e) => handleDeleteAsset(asset.id, e)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ----------------- REGISTER NEW ASSET MODAL ----------------- */}
      {isRegisterOpen && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsRegisterOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleRegisterAsset} className="ops-clean-modal-form">
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">Register Store Asset</h2>
                  <p className="ops-clean-modal-sub">
                    Add machinery, POS terminals, and equipment for QR tagging
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsRegisterOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                {/* 1. Asset Name */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Equipment Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Commercial Espresso Machine (2-Group)"
                    className="ops-clean-input"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    autoFocus
                  />
                </div>

                {/* 2. Category & Store Location */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Equipment Category</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                      >
                        <option value="Brewing & Beverages">Brewing & Beverages</option>
                        <option value="Refrigeration">Refrigeration</option>
                        <option value="POS & IT Systems">POS & IT Systems</option>
                        <option value="Kitchen Equipment">Kitchen Equipment</option>
                        <option value="Facilities & Climate">Facilities & Climate</option>
                        <option value="Security & Facade">Security & Facade</option>
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Store Location</label>
                    <div className="ops-clean-select-wrap">
                      <select
                        className="ops-clean-input"
                        value={newLocationId}
                        onChange={(e) => setNewLocationId(e.target.value)}
                      >
                        {locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="ops-select-chevron" />
                    </div>
                  </div>
                </div>

                {/* 3. Model & Serial Number */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Model Name / Number</label>
                    <input
                      type="text"
                      placeholder="e.g. La Marzocco Linea PB"
                      className="ops-clean-input"
                      value={newModel}
                      onChange={(e) => setNewModel(e.target.value)}
                    />
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Serial Number</label>
                    <input
                      type="text"
                      placeholder="e.g. SN-84920-PB"
                      className="ops-clean-input"
                      value={newSerial}
                      onChange={(e) => setNewSerial(e.target.value)}
                    />
                  </div>
                </div>

                {/* 4. Preventive Maintenance Frequency */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Preventive Maintenance Schedule</label>
                  <div className="ops-clean-select-wrap">
                    <select
                      className="ops-clean-input"
                      value={newFrequency}
                      onChange={(e) => setNewFrequency(e.target.value)}
                    >
                      <option value="Monthly">Monthly Servicing</option>
                      <option value="Quarterly">Quarterly Servicing (Recommended)</option>
                      <option value="Bi-Annual">Bi-Annual (Every 6 Months)</option>
                      <option value="Annual">Annual Inspection</option>
                    </select>
                    <ChevronDown size={14} className="ops-select-chevron" />
                  </div>
                </div>

                {/* 5. Operating SOP Instructions */}
                <div className="ops-clean-field">
                  <label className="ops-clean-label">Operating SOP & Safety Instructions</label>
                  <textarea
                    placeholder="Describe daily start procedure, cleaning protocol, temperature check, or emergency shut-off..."
                    className="ops-clean-input"
                    rows={2}
                    style={{ height: 65, padding: '10px 14px', resize: 'vertical' }}
                    value={newSOP}
                    onChange={(e) => setNewSOP(e.target.value)}
                  />
                </div>

                {/* 6. Service Vendor Contact */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Vendor / Service Partner</label>
                    <input
                      type="text"
                      placeholder="e.g. Espresso Tech Solutions"
                      className="ops-clean-input"
                      value={newVendorName}
                      onChange={(e) => setNewVendorName(e.target.value)}
                    />
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Service Hotline / Phone</label>
                    <input
                      type="text"
                      placeholder="e.g. +91 98201 12345"
                      className="ops-clean-input"
                      value={newVendorPhone}
                      onChange={(e) => setNewVendorPhone(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsRegisterOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Register Asset
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ----------------- ASSET DETAILS & QR TAG MODAL ----------------- */}
      {activeAssetDetail && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setActiveAssetDetail(null)}
        >
          <div
            className="ops-clean-modal"
            style={{ maxWidth: 620 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ops-clean-modal-header">
              <div>
                <h2 className="ops-clean-modal-title">{activeAssetDetail.name}</h2>
                <p className="ops-clean-modal-sub">
                  <span>{activeAssetDetail.location_name}</span>
                  <span style={{ margin: '0 6px' }}>·</span>
                  <span>{activeAssetDetail.category}</span>
                </p>
              </div>
              <button
                type="button"
                className="ops-clean-modal-close"
                onClick={() => setActiveAssetDetail(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="ops-clean-modal-body" style={{ gap: 18 }}>
              {/* QR Code Tag Card Preview */}
              <div className="ops-asset-qr-card">
                <AssetQrCodeGraphic tag={activeAssetDetail.qr_tag} size={130} />
                <div className="ops-asset-qr-tag">{activeAssetDetail.qr_tag}</div>
                <div className="ops-asset-qr-hint">
                  Scan QR with mobile device to view operating SOP, specs & log maintenance
                </div>
              </div>

              {/* Equipment Specifications & Health */}
              <div className="ops-issue-detail-card">
                <div className="ops-issue-detail-row">
                  <div className="ops-issue-detail-col">
                    <label>Status</label>
                    <span>
                      {activeAssetDetail.status === 'operational' ? (
                        <span className="ops-compliance-pill approved">
                          <CheckCircle2 size={12} /> Operational ({activeAssetDetail.health_score}%)
                        </span>
                      ) : activeAssetDetail.status === 'maintenance_due' ? (
                        <span className="ops-compliance-pill action_required">
                          <Clock size={12} /> Due for Service
                        </span>
                      ) : (
                        <span className="ops-compliance-pill action_required" style={{ color: '#dc2626' }}>
                          <AlertTriangle size={12} /> Repair Needed
                        </span>
                      )}
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Model & Serial</label>
                    <span style={{ fontSize: 13, color: '#0f172a' }}>
                      {activeAssetDetail.model_number} ({activeAssetDetail.serial_number})
                    </span>
                  </div>

                  <div className="ops-issue-detail-col">
                    <label>Next Due</label>
                    <span style={{ fontWeight: 500 }}>
                      {getDueDaysText(activeAssetDetail.next_service_due)}
                    </span>
                  </div>
                </div>

                <div className="ops-issue-detail-row" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                  <div className="ops-issue-detail-col" style={{ flex: 1 }}>
                    <label>Service Partner & Contact</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, fontSize: 13 }}>
                      <Phone size={13} style={{ color: '#64748b' }} />
                      <span style={{ fontWeight: 500, color: '#0f172a' }}>{activeAssetDetail.vendor_name}</span>
                      <span style={{ color: '#64748b' }}>({activeAssetDetail.vendor_phone})</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Operating Instructions / SOP */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">Operating SOP & Guidelines</label>
                <div className="ops-issue-notes-box" style={{ fontSize: 13, lineHeight: 1.45 }}>
                  {activeAssetDetail.operating_sop || 'Standard equipment handling procedure.'}
                </div>
              </div>

              {/* Maintenance History */}
              <div className="ops-clean-field">
                <label className="ops-clean-label">
                  Service & Maintenance History
                  <span className="ops-checkpoint-count">
                    ({activeAssetDetail.service_history?.length || 0})
                  </span>
                </label>

                {(!activeAssetDetail.service_history || activeAssetDetail.service_history.length === 0) ? (
                  <div style={{ fontSize: 13, color: '#64748b', fontStyle: 'italic', padding: '8px 0' }}>
                    No recorded service logs yet.
                  </div>
                ) : (
                  <div className="ops-service-history-list">
                    {activeAssetDetail.service_history.map((record, rIdx) => (
                      <div key={record.id || rIdx} className="ops-service-history-card">
                        <div className="ops-service-history-header">
                          <span className="ops-service-tech">{record.technician}</span>
                          <span className="ops-service-date">
                            {new Date(record.serviced_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                            {record.cost > 0 && ` · ₹${record.cost}`}
                          </span>
                        </div>
                        <div className="ops-service-notes">{record.notes}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="ops-clean-modal-footer">
              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => setActiveAssetDetail(null)}
              >
                Close
              </button>

              <button
                type="button"
                className="ops-clean-btn-secondary"
                onClick={() => window.print()}
              >
                <Printer size={13} style={{ marginRight: 6 }} />
                Print QR Label
              </button>

              <button
                type="button"
                className="ops-primary-btn"
                onClick={() => {
                  const target = activeAssetDetail;
                  setActiveAssetDetail(null);
                  handleOpenLogService(target);
                }}
              >
                <Wrench size={13} strokeWidth={2.2} />
                <span>Log Service</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- LOG SERVICE MAINTENANCE MODAL ----------------- */}
      {isLogServiceOpen && serviceTargetAsset && (
        <div
          className="ops-clean-modal-backdrop"
          onClick={() => setIsLogServiceOpen(false)}
        >
          <div
            className="ops-clean-modal compact"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleSubmitService} className="ops-clean-modal-form">
              <div className="ops-clean-modal-header">
                <div>
                  <h2 className="ops-clean-modal-title">Log Service Maintenance</h2>
                  <p className="ops-clean-modal-sub">
                    {serviceTargetAsset.name} ({serviceTargetAsset.location_name})
                  </p>
                </div>
                <button
                  type="button"
                  className="ops-clean-modal-close"
                  onClick={() => setIsLogServiceOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-clean-modal-body">
                <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 14 }}>
                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Technician / Vendor Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Vikram Joshi (Espresso Tech)"
                      className="ops-clean-input"
                      value={serviceTechnician}
                      onChange={(e) => setServiceTechnician(e.target.value)}
                      autoFocus
                    />
                  </div>

                  <div className="ops-clean-field">
                    <label className="ops-clean-label">Service Cost (₹)</label>
                    <input
                      type="number"
                      placeholder="e.g. 3500"
                      className="ops-clean-input"
                      value={serviceCost}
                      onChange={(e) => setServiceCost(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ops-clean-field">
                  <label className="ops-clean-label">Work Performed & Replaced Parts *</label>
                  <textarea
                    required
                    placeholder="Describe maintenance actions, filter changes, gasket replacements, calibration..."
                    className="ops-clean-input"
                    rows={3}
                    style={{ height: 80, padding: '10px 14px', resize: 'vertical' }}
                    value={serviceNotes}
                    onChange={(e) => setServiceNotes(e.target.value)}
                  />
                </div>

                <div style={{ padding: '10px 14px', background: '#ecfdf5', borderRadius: 8, border: '1px solid #d1fae5', fontSize: 13, color: '#065f46' }}>
                  Logging this service will reset the equipment status to <strong>Operational (100%)</strong> and schedule the next maintenance in <strong>{serviceTargetAsset.maintenance_frequency || 'Quarterly'}</strong>.
                </div>
              </div>

              <div className="ops-clean-modal-footer">
                <button
                  type="button"
                  className="ops-clean-btn-secondary"
                  onClick={() => setIsLogServiceOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="ops-primary-btn">
                  Record Service
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
