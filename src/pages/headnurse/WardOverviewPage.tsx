import React from 'react';
import { Building2 } from 'lucide-react';
import { useNexCare } from '../../context/NexCareContext';
import { Badge, Card, PageHeader } from '../../components/ui/NexCareUI';

export const WardOverviewPage: React.FC = () => {
  const { db } = useNexCare();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ward Overview & Activity"
        subtitle="Monitor real-time occupancy, bed readiness, and assigned nursing coverage across every hospital ward."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {db.wards.map((ward) => {
          const wardBeds = db.beds.filter((b) => b.wardId === ward.id);
          const occupied = wardBeds.filter((b) => b.status === 'Occupied');
          const available = wardBeds.filter((b) => b.status === 'Available');
          const cleaning = wardBeds.filter((b) => b.status === 'Awaiting Cleaning');
          const pct = Math.round((occupied.length / Math.max(1, wardBeds.length)) * 100);
          const wardNurses = db.staff.filter(
            (s) => s.role === 'nurse' && s.assignedWardId === ward.id && s.status === 'Active',
          );

          return (
            <Card key={ward.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">{ward.name}</h3>
                  <p className="text-xs text-slate-500">
                    {ward.department} • {ward.floor}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Building2 className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-4">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>Occupancy</span>
                  <span>
                    {occupied.length} / {wardBeds.length} ({pct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-teal-600" style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 text-xs">
                <Badge tone="green">{available.length} Available</Badge>
                <Badge tone="teal">{occupied.length} Occupied</Badge>
                {cleaning.length > 0 && <Badge tone="amber">{cleaning.length} Cleaning</Badge>}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3 text-xs">
                <p className="font-semibold text-slate-700">Allocated Nurses ({wardNurses.length})</p>
                <p className="mt-1 text-slate-500">
                  {wardNurses.map((n) => `${n.name} (${n.shift})`).join(', ') || 'Cross-ward coverage'}
                </p>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
