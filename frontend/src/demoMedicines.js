// Fictional inventory only. Quantities live in the local emulator.
export const demoMedicines = [
  {name:'Demo item', batch:'DEMO-01'},
  {name:'Sample medication', batch:'S-01'},
  {name:'Test item X', batch:'TEST-X'} ,
  {"name":"Paracetamol 500 mg tablets","batch":"LOCAL-PAR-01"},
  {"name":"Cetirizine 10 mg tablets","batch":"LOCAL-CET-01"},
  {"name":"Omeprazole 20 mg capsules","batch":"LOCAL-OME-01"},
  {"name":"Ibuprofen 200 mg tablets","batch":"LOCAL-IBU-01"},
  {"name":"Oral rehydration salts sachets","batch":"LOCAL-ORS-01"},
  {"name":"Saline nasal spray","batch":"LOCAL-SAL-01"},
  {"name":"Calamine lotion","batch":"LOCAL-CAL-01"},
  {"name":"Antacid suspension","batch":"LOCAL-ANT-01"},
  {"name":"Amoxicillin 500 mg capsules","batch":"LOCAL-AMX-01"},
  {"name":"Folic acid tablets","batch":"LOCAL-FOL-01"}
];

// Fictional sample starting stock; never treat as a real pharmacy count.
export const demoStockQuantity=batch=>({"LOCAL-PAR-01":80,"LOCAL-CET-01":45,"LOCAL-OME-01":50,"LOCAL-IBU-01":60,"LOCAL-ORS-01":35,"LOCAL-SAL-01":20,"LOCAL-CAL-01":15,"LOCAL-ANT-01":25,"LOCAL-AMX-01":0,"LOCAL-FOL-01":0})[batch] ?? (batch==='TEST-X'?0:100);
