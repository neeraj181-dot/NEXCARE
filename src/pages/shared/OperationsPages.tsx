import { FormEvent, useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorBanner, FormField, inputCls, PageHeader } from '../../components/ui/NexCareUI';
import { useNexCare } from '../../context/NexCareContext';
import { stockDaysRemaining } from '../../types/operations';
import { formatDateTime } from '../../utils/formatters';

export function LabResultsPage() {
  const { db, session, recordBloodCollection, recordLabResult, verifyLabResult } = useNexCare();
  const [error, setError] = useState('');
  const isLab = session?.role === 'lab';
  const admissions = db.admissions.filter((item) => {
    if (isLab) return true;
    if (session?.role === 'doctor') return item.assignedDoctorId === session.userId;
    return session?.role === 'patient' && item.patientId === session.linkedPatientId;
  });
  const results = db.labResults.filter((item) =>
    (isLab || item.verifiedAt) && admissions.some((admission) => admission.id === item.admissionId));

  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = recordLabResult(String(form.get('admission')), String(form.get('test')), String(form.get('result')));
    setError(response.error ?? '');
    if (response.ok) event.currentTarget.reset();
  }

  return <div className="space-y-6">
    <PageHeader title="Diagnostic Results" subtitle="Inpatient laboratory tests and verification history" />
    {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
    {isLab && <Card title="Blood Collection" subtitle="Record the collection at the bedside to arm fall observation for the assigned camera.">
      <form className="flex flex-wrap items-end gap-4" onSubmit={(event) => {
        event.preventDefault();
        const input = new FormData(event.currentTarget);
        const response = recordBloodCollection(String(input.get('collectionAdmission')));
        setError(response.error ?? '');
        if (response.ok) event.currentTarget.reset();
      }}>
        <FormField label="Inpatient" required>
          <select name="collectionAdmission" className={inputCls} required defaultValue="">
            <option value="">Select inpatient</option>
            {admissions.filter((item) => item.status !== 'Discharged').map((item) =>
              <option key={item.id} value={item.id}>{item.patientName} · {item.bedNumber}</option>)}
          </select>
        </FormField>
        <Button type="submit">Record Blood Collection</Button>
      </form>
    </Card>}
    {isLab && <Card title="Enter Result">
      <form onSubmit={record} className="grid gap-4 md:grid-cols-3">
        <FormField label="Inpatient" required>
          <select name="admission" className={inputCls} required defaultValue="">
            <option value="">Select inpatient</option>
            {admissions.filter((item) => item.status !== 'Discharged').map((item) =>
              <option key={item.id} value={item.id}>{item.patientName} · {item.bedNumber}</option>)}
          </select>
        </FormField>
        <FormField label="Test" required><input name="test" className={inputCls} placeholder="CBC, blood sugar, or other test" required /></FormField>
        <FormField label="Result and units" required><textarea name="result" className={inputCls} required /></FormField>
        <div><Button type="submit">Save Pending Result</Button></div>
      </form>
    </Card>}
    <Card title="Result History" noPadding>
      <DataTable data={results} rowKey={(item) => item.id} emptyTitle="No results available" columns={[
        { key: 'patient', header: 'Patient', render: (item) => admissions.find((admission) => admission.id === item.admissionId)?.patientName },
        { key: 'test', header: 'Test', render: (item) => item.test },
        { key: 'result', header: 'Result', render: (item) => <span className="whitespace-pre-wrap">{item.result}</span> },
        { key: 'entered', header: 'Recorded', render: (item) => formatDateTime(item.recordedAt) },
        { key: 'verification', header: 'Verification', render: (item) => item.verifiedAt
          ? <span>{item.verifiedBy} · {formatDateTime(item.verifiedAt)}</span>
          : <Button size="sm" onClick={() => verifyLabResult(item.id)}>Verify Result</Button> },
      ]} />
    </Card>
  </div>;
}

export function PharmacyPage() {
  const { db, addStockBatch, dispenseBatch } = useNexCare();
  const [error, setError] = useState('');
  const [prescriptionId, setPrescriptionId] = useState('');
  const [batchId, setBatchId] = useState('');
  const prescriptions = db.prescriptions.filter((item) => item.verificationStatus === 'Verified' && !item.dispensedConfirmed);
  const selected = prescriptions.find((item) => item.id === prescriptionId);
  const matchingBatches = db.stockBatches.filter((item) => selected &&
    item.medicine.toLowerCase() === selected.medicineName.trim().toLowerCase() &&
    item.quantity > 0 && stockDaysRemaining(item.expiry) >= 0);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = addStockBatch({ medicine: String(form.get('medicine')).trim(), batch: String(form.get('batch')).trim(),
      expiry: String(form.get('expiry')), quantity: Number(form.get('quantity')) });
    setError(response.error ?? '');
    if (response.ok) event.currentTarget.reset();
  }

  function dispense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = dispenseBatch(prescriptionId, batchId, Number(new FormData(event.currentTarget).get('quantity')));
    setError(response.error ?? '');
    if (response.ok) {
      event.currentTarget.reset();
      setPrescriptionId('');
      setBatchId('');
    }
  }

  return <div className="space-y-6">
    <PageHeader title="Pharmacy" subtitle="Batch inventory and dispensing for verified prescriptions" />
    {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
    <div className="grid gap-6 xl:grid-cols-2">
      <Card title="Register Stock Batch">
        <form onSubmit={add} className="grid gap-4 sm:grid-cols-2">
          <FormField label="Medicine" required><input name="medicine" className={inputCls} required /></FormField>
          <FormField label="Batch number" required><input name="batch" className={inputCls} required /></FormField>
          <FormField label="Expiry date" required><input type="date" name="expiry" className={inputCls} required /></FormField>
          <FormField label="Units in stock" required><input type="number" name="quantity" min={1} className={inputCls} required /></FormField>
          <div><Button type="submit">Add Stock Batch</Button></div>
        </form>
      </Card>
      <Card title="Dispense Prescription">
        <form onSubmit={dispense} className="space-y-4">
          <FormField label="Verified prescription" required>
            <select className={inputCls} value={prescriptionId} required onChange={(event) => {
              setPrescriptionId(event.target.value);
              setBatchId('');
            }}>
              <option value="">Select prescription</option>
              {prescriptions.map((item) => <option key={item.id} value={item.id}>{item.patientName} · {item.medicineName} · {item.dosage}</option>)}
            </select>
          </FormField>
          <FormField label="Stock batch" required>
            <select className={inputCls} value={batchId} onChange={(event) => setBatchId(event.target.value)} required>
              <option value="">{selected && !matchingBatches.length ? 'No eligible stock batches' : 'Select batch'}</option>
              {matchingBatches.map((item) => <option key={item.id} value={item.id}>{item.batch} · {item.quantity} available · expires {item.expiry}</option>)}
            </select>
          </FormField>
          <FormField label="Units to dispense" required><input type="number" name="quantity" min={1} className={inputCls} required /></FormField>
          <Button type="submit" disabled={!batchId}>Record Dispensing</Button>
        </form>
      </Card>
    </div>
    <Card title="Stock by Batch" noPadding>
      <DataTable data={db.stockBatches} rowKey={(item) => item.id} emptyTitle="No stock batches" columns={[
        { key: 'medicine', header: 'Medicine', render: (item) => item.medicine },
        { key: 'batch', header: 'Batch', render: (item) => item.batch },
        { key: 'quantity', header: 'Units', render: (item) => item.quantity },
        { key: 'expiry', header: 'Expiry', render: (item) => item.expiry },
        { key: 'status', header: 'Stock Notices', render: (item) => {
          const days = stockDaysRemaining(item.expiry);
          return <div className="flex flex-wrap gap-1">
            {item.quantity <= 10 && <Badge tone="amber">Low stock</Badge>}
            {days < 0 ? <Badge tone="red">Expired</Badge> : days <= 30 && <Badge tone="amber">Near expiry</Badge>}
            {item.quantity > 10 && days > 30 && <Badge tone="green">Available</Badge>}
          </div>;
        } },
      ]} />
    </Card>
    <Card title="Dispensing History" noPadding>
      <DataTable data={db.dispensing} rowKey={(item) => item.id} emptyTitle="No dispensing recorded" columns={[
        { key: 'prescription', header: 'Prescription', render: (item) => item.prescriptionId },
        { key: 'batch', header: 'Batch', render: (item) => db.stockBatches.find((stock) => stock.id === item.batchId)?.batch ?? item.batchId },
        { key: 'quantity', header: 'Units', render: (item) => item.quantity },
        { key: 'staff', header: 'Dispensed by', render: (item) => item.recordedBy },
        { key: 'time', header: 'Time', render: (item) => formatDateTime(item.recordedAt) },
      ]} />
    </Card>
  </div>;
}
