import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BedDouble, Building2, Edit3, Plus, Sparkles, Wrench } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Bed, BedStatus, Ward } from '../../types/nexcare';
import {
  Badge,
  BadgeTone,
  Button,
  Card,
  FormField,
  inputCls,
  Modal,
  PageHeader,
  StatCard,
} from '../../components/ui/NexCareUI';

const STATUS_TONE: Record<BedStatus, BadgeTone> = {
  Available: 'green',
  Occupied: 'teal',
  Reserved: 'blue',
  'Awaiting Cleaning': 'amber',
  'Under Maintenance': 'red',
};

const CARD_ACCENT: Record<BedStatus, string> = {
  Available: 'border-emerald-200 bg-white',
  Occupied: 'border-teal-300 bg-teal-50/30',
  Reserved: 'border-sky-200 bg-sky-50/30',
  'Awaiting Cleaning': 'border-amber-300 bg-amber-50/30',
  'Under Maintenance': 'border-rose-200 bg-rose-50/30',
};

export const BedWardBoardPage: React.FC = () => {
  const { db, session, createWard, updateWard, addBed, updateBed, changeBedStatus } = useNexCare();
  const navigate = useNavigate();

  const [wardFilter, setWardFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BedStatus>('ALL');
  const [search, setSearch] = useState('');

  const [wardModalOpen, setWardModalOpen] = useState(false);
  const [editingWard, setEditingWard] = useState<Ward | null>(null);
  const [wardForm, setWardForm] = useState({
    name: '',
    code: '',
    department: 'Internal Medicine',
    floor: '2nd Floor',
    dailyRate: 3000,
    capacity: 6,
    description: '',
  });

  const [bedModalOpen, setBedModalOpen] = useState(false);
  const [editingBed, setEditingBed] = useState<Bed | null>(null);
  const [bedForm, setBedForm] = useState({
    bedNumber: '',
    wardId: db.wards[0]?.id || '',
    cameraId: '',
    notes: '',
  });

  const canManageStructure =
    session?.role === 'admin' || session?.role === 'receptionist' || session?.role === 'head-nurse';

  const counts = useMemo(() => {
    const map: Record<BedStatus, number> = {
      Available: 0,
      Occupied: 0,
      Reserved: 0,
      'Awaiting Cleaning': 0,
      'Under Maintenance': 0,
    };
    for (const b of db.beds) map[b.status] += 1;
    return map;
  }, [db.beds]);

  const filteredBeds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.beds.filter((b) => {
      const matchWard = wardFilter === 'ALL' || b.wardId === wardFilter;
      const matchStatus = statusFilter === 'ALL' || b.status === statusFilter;
      const matchSearch =
        !q ||
        b.bedNumber.toLowerCase().includes(q) ||
        b.wardName.toLowerCase().includes(q) ||
        (b.patientName || '').toLowerCase().includes(q) ||
        (b.admissionId || '').toLowerCase().includes(q);
      return matchWard && matchStatus && matchSearch;
    });
  }, [db.beds, wardFilter, statusFilter, search]);

  const openNewWard = () => {
    setEditingWard(null);
    setWardForm({
      name: '',
      code: '',
      department: 'Internal Medicine',
      floor: '2nd Floor',
      dailyRate: 3000,
      capacity: 6,
      description: '',
    });
    setWardModalOpen(true);
  };

  const openEditWard = (w: Ward) => {
    setEditingWard(w);
    setWardForm({
      name: w.name,
      code: w.code,
      department: w.department,
      floor: w.floor,
      dailyRate: w.dailyRate,
      capacity: w.capacity,
      description: w.description,
    });
    setWardModalOpen(true);
  };

  const handleSaveWard = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingWard) {
      updateWard(editingWard.id, wardForm);
    } else {
      createWard(wardForm);
    }
    setWardModalOpen(false);
  };

  const openNewBed = () => {
    setEditingBed(null);
    setBedForm({
      bedNumber: '',
      wardId: db.wards[0]?.id || '',
      cameraId: '',
      notes: '',
    });
    setBedModalOpen(true);
  };

  const openEditBed = (b: Bed) => {
    setEditingBed(b);
    setBedForm({
      bedNumber: b.bedNumber,
      wardId: b.wardId,
      cameraId: b.cameraId || '',
      notes: b.notes || '',
    });
    setBedModalOpen(true);
  };

  const handleSaveBed = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingBed) {
      const ward = db.wards.find((w) => w.id === bedForm.wardId);
      updateBed(editingBed.id, {
        bedNumber: bedForm.bedNumber.trim().toUpperCase(),
        wardId: bedForm.wardId,
        wardName: ward?.name || editingBed.wardName,
        cameraId: bedForm.cameraId.trim() || undefined,
        notes: bedForm.notes.trim() || undefined,
      });
    } else {
      addBed(bedForm);
    }
    setBedModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ward & Visual Bed Board"
        subtitle="Real-time bed allocation, housekeeping turnover, and maintenance controls across hospital wards."
        actions={
          canManageStructure && (
            <>
              <Button variant="outline" onClick={openNewWard}>
                <Building2 className="h-4 w-4" />
                Create Ward
              </Button>
              <Button onClick={openNewBed}>
                <Plus className="h-4 w-4" />
                Add Bed
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Available"
          value={counts.Available}
          icon={<BedDouble className="h-5 w-5" />}
          tone="green"
          onClick={() => setStatusFilter('Available')}
        />
        <StatCard
          label="Occupied"
          value={counts.Occupied}
          icon={<BedDouble className="h-5 w-5" />}
          tone="teal"
          onClick={() => setStatusFilter('Occupied')}
        />
        <StatCard
          label="Reserved"
          value={counts.Reserved}
          icon={<BedDouble className="h-5 w-5" />}
          tone="navy"
          onClick={() => setStatusFilter('Reserved')}
        />
        <StatCard
          label="Awaiting Cleaning"
          value={counts['Awaiting Cleaning']}
          icon={<Sparkles className="h-5 w-5" />}
          tone="amber"
          onClick={() => setStatusFilter('Awaiting Cleaning')}
        />
        <StatCard
          label="Maintenance"
          value={counts['Under Maintenance']}
          icon={<Wrench className="h-5 w-5" />}
          tone="red"
          onClick={() => setStatusFilter('Under Maintenance')}
        />
      </div>

      {/* Filters */}
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bed number, patient, or Admission ID..."
            className={inputCls}
          />
          <select
            value={wardFilter}
            onChange={(e) => setWardFilter(e.target.value)}
            className={inputCls}
          >
            <option value="ALL">All Wards ({db.wards.length})</option>
            {db.wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BedStatus)}
            className={inputCls}
          >
            <option value="ALL">All Bed Statuses</option>
            <option value="Available">Available</option>
            <option value="Occupied">Occupied</option>
            <option value="Reserved">Reserved</option>
            <option value="Awaiting Cleaning">Awaiting Cleaning</option>
            <option value="Under Maintenance">Under Maintenance</option>
          </select>
        </div>
      </Card>

      {/* Wards Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        {db.wards.map((w) => {
          const wardBeds = db.beds.filter((b) => b.wardId === w.id);
          const occ = wardBeds.filter((b) => b.status === 'Occupied').length;
          return (
            <Card key={w.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{w.name}</p>
                  <p className="text-xs text-slate-500">
                    {w.department} • {w.floor} • INR {w.dailyRate}/day
                  </p>
                </div>
                {canManageStructure && (
                  <button
                    type="button"
                    onClick={() => openEditWard(w)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="Edit Ward"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Occupied: <strong>{occ}</strong> / {wardBeds.length} beds
                </span>
                <span className="font-medium text-teal-700">
                  {wardBeds.filter((b) => b.status === 'Available').length} free
                </span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Visual Bed Board Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filteredBeds.map((bed) => (
          <div
            key={bed.id}
            className={`flex flex-col justify-between rounded-xl border p-4 shadow-sm ${CARD_ACCENT[bed.status]}`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-base font-bold text-slate-900">{bed.bedNumber}</p>
                  <p className="text-xs text-slate-500">{bed.wardName}</p>
                </div>
                <Badge tone={STATUS_TONE[bed.status]}>{bed.status}</Badge>
              </div>

              <div className="mt-3 min-h-[56px] rounded-lg border border-slate-200/70 bg-white/80 p-2.5 text-xs">
                {bed.status === 'Occupied' ? (
                  <>
                    <p className="font-semibold text-slate-900">{bed.patientName}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-teal-700">{bed.admissionId}</p>
                  </>
                ) : (
                  <p className="text-slate-500">
                    {bed.notes || `Ready for ${bed.status === 'Available' ? 'new inpatient admission' : bed.status.toLowerCase()}.`}
                  </p>
                )}
              </div>

              {bed.cameraId && (
                <p className="mt-2 text-[11px] text-slate-400">Safety Camera: {bed.cameraId}</p>
              )}
            </div>

            {canManageStructure && (
              <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-3">
                {bed.status === 'Available' && (session?.role === 'receptionist' || session?.role === 'admin') && (
                  <Button size="sm" onClick={() => navigate('/reception/admissions')}>
                    Allocate
                  </Button>
                )}
                {bed.status === 'Awaiting Cleaning' && (
                  <Button size="sm" onClick={() => changeBedStatus(bed.id, 'Available', 'Cleaned & ready')}>
                    Mark Available
                  </Button>
                )}
                {bed.status === 'Available' && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => changeBedStatus(bed.id, 'Reserved', 'Reserved by desk')}
                    >
                      Reserve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => changeBedStatus(bed.id, 'Under Maintenance', 'Scheduled maintenance')}
                    >
                      Maintenance
                    </Button>
                  </>
                )}
                {(bed.status === 'Reserved' || bed.status === 'Under Maintenance') && (
                  <Button size="sm" variant="outline" onClick={() => changeBedStatus(bed.id, 'Available', '')}>
                    Mark Available
                  </Button>
                )}
                {bed.status === 'Occupied' && (session?.role === 'receptionist' || session?.role === 'admin') && (
                  <Button size="sm" variant="outline" onClick={() => navigate('/reception/discharge')}>
                    Discharge Flow
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => openEditBed(bed)}>
                  Edit
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Ward Modal */}
      <Modal
        open={wardModalOpen}
        onClose={() => setWardModalOpen(false)}
        title={editingWard ? `Edit Ward — ${editingWard.name}` : 'Create New Ward'}
        size="md"
      >
        <form onSubmit={handleSaveWard} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Ward Name" required>
              <input
                type="text"
                required
                value={wardForm.name}
                onChange={(e) => setWardForm({ ...wardForm, name: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Ward Code" required>
              <input
                type="text"
                required
                value={wardForm.code}
                onChange={(e) => setWardForm({ ...wardForm, code: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Department" required>
              <input
                type="text"
                required
                value={wardForm.department}
                onChange={(e) => setWardForm({ ...wardForm, department: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Floor" required>
              <input
                type="text"
                required
                value={wardForm.floor}
                onChange={(e) => setWardForm({ ...wardForm, floor: e.target.value })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Daily Bed Rate (INR)" required>
              <input
                type="number"
                min={0}
                required
                value={wardForm.dailyRate}
                onChange={(e) => setWardForm({ ...wardForm, dailyRate: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
            <FormField label="Capacity" required>
              <input
                type="number"
                min={1}
                required
                value={wardForm.capacity}
                onChange={(e) => setWardForm({ ...wardForm, capacity: Number(e.target.value) })}
                className={inputCls}
              />
            </FormField>
          </div>
          <FormField label="Description">
            <textarea
              rows={2}
              value={wardForm.description}
              onChange={(e) => setWardForm({ ...wardForm, description: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWardModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Ward</Button>
          </div>
        </form>
      </Modal>

      {/* Bed Modal */}
      <Modal
        open={bedModalOpen}
        onClose={() => setBedModalOpen(false)}
        title={editingBed ? `Edit Bed — ${editingBed.bedNumber}` : 'Add New Bed'}
        size="md"
      >
        <form onSubmit={handleSaveBed} className="space-y-4">
          <FormField label="Bed Number" required>
            <input
              type="text"
              required
              value={bedForm.bedNumber}
              onChange={(e) => setBedForm({ ...bedForm, bedNumber: e.target.value })}
              placeholder="e.g. GMA-107"
              className={inputCls}
            />
          </FormField>
          <FormField label="Ward" required>
            <select
              value={bedForm.wardId}
              onChange={(e) => setBedForm({ ...bedForm, wardId: e.target.value })}
              className={inputCls}
            >
              {db.wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Associated Camera ID (Optional)">
            <input
              type="text"
              value={bedForm.cameraId}
              onChange={(e) => setBedForm({ ...bedForm, cameraId: e.target.value })}
              placeholder="e.g. CAM-GMA-07"
              className={inputCls}
            />
          </FormField>
          <FormField label="Notes">
            <input
              type="text"
              value={bedForm.notes}
              onChange={(e) => setBedForm({ ...bedForm, notes: e.target.value })}
              className={inputCls}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBedModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Bed</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
