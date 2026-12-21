export interface LabResult {
  id: string;
  admissionId: string;
  test: string;
  result: string;
  recordedAt: string;
  verifiedBy?: string;
  verifiedAt?: string;
}

export interface StockBatch {
  id: string;
  medicine: string;
  batch: string;
  expiry: string;
  quantity: number;
}

export interface DispenseEntry {
  id: string;
  prescriptionId: string;
  batchId: string;
  quantity: number;
  recordedBy: string;
  recordedAt: string;
}

export function stockDaysRemaining(expiry: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((Date.parse(expiry + 'T00:00:00') - today.getTime()) / 86_400_000);
}
