import { Admission, Patient, Prescription, SafetyWarning, StaffAccount } from '../types/nexcare';

/**
 * Advisory AI Prescription Safety Checker.
 * Returns structured warnings for allergy conflicts, duplicate ingredients,
 * potential drug-drug interactions, and missing clinical fields.
 * ADVISORY ONLY: Doctors retain full clinical decision-making authority.
 */

interface DrugInteractionRule {
  drugA: string[];
  drugB: string[];
  severity: 'critical' | 'warning';
  reason: string;
}

const INTERACTION_RULES: DrugInteractionRule[] = [
  {
    drugA: ['warfarin', 'coumadin'],
    drugB: ['aspirin', 'ibuprofen', 'diclofenac', 'naproxen', 'ketorolac'],
    severity: 'critical',
    reason: 'Concurrent anticoagulant and NSAID/antiplatelet increases major bleeding risk.',
  },
  {
    drugA: ['lisinopril', 'enalapril', 'ramipril', 'losartan'],
    drugB: ['spironolactone', 'potassium'],
    severity: 'warning',
    reason: 'ACE inhibitor / ARB with potassium-sparing agent may cause hyperkalaemia.',
  },
  {
    drugA: ['amoxicillin', 'ampicillin', 'piperacillin', 'penicillin'],
    drugB: ['methotrexate'],
    severity: 'warning',
    reason: 'Penicillins can reduce renal clearance of methotrexate, increasing toxicity.',
  },
  {
    drugA: ['metformin'],
    drugB: ['furosemide', 'contrast'],
    severity: 'warning',
    reason: 'Monitor renal function closely; altered clearance may increase lactic acidosis risk.',
  },
  {
    drugA: ['ciprofloxacin', 'levofloxacin'],
    drugB: ['theophylline', 'warfarin', 'tizanidine'],
    severity: 'warning',
    reason: 'Fluoroquinolone inhibition may elevate serum concentration of co-administered agent.',
  },
  {
    drugA: ['ondansetron'],
    drugB: ['amiodarone', 'haloperidol', 'azithromycin'],
    severity: 'warning',
    reason: 'Additive QT interval prolongation risk; monitor ECG.',
  },
];

const ALLERGY_CROSS_REACTIVITY: Record<string, string[]> = {
  penicillin: ['amoxicillin', 'ampicillin', 'augmentin', 'piperacillin', 'tazobactam'],
  sulfa: ['sulfamethoxazole', 'trimethoprim', 'furosemide', 'celecoxib'],
  nsaid: ['ibuprofen', 'aspirin', 'diclofenac', 'naproxen', 'ketorolac'],
  aspirin: ['aspirin', 'ibuprofen', 'naproxen'],
  cephalosporin: ['ceftriaxone', 'cefazolin', 'cefuroxime', 'cephalexin'],
};

export function evaluatePrescriptionSafety(params: {
  patient: Patient | undefined;
  activePrescriptions: Prescription[];
  candidate: {
    medicineName: string;
    activeIngredient: string;
    dosage: string;
    route: string;
    frequency: string;
    duration: string;
    startDate: string;
  };
}): SafetyWarning[] {
  const warnings: SafetyWarning[] = [];
  const { patient, activePrescriptions, candidate } = params;

  const medLower = candidate.medicineName.trim().toLowerCase();
  const ingLower = (candidate.activeIngredient || candidate.medicineName).trim().toLowerCase();

  // 1. Missing information check
  const missing: string[] = [];
  if (!candidate.medicineName.trim()) missing.push('medicine name');
  if (!candidate.dosage.trim()) missing.push('dosage');
  if (!candidate.route.trim()) missing.push('route');
  if (!candidate.frequency.trim()) missing.push('frequency');
  if (!candidate.duration.trim()) missing.push('duration');
  if (!candidate.startDate.trim()) missing.push('start date');

  if (missing.length > 0 && candidate.medicineName.trim()) {
    warnings.push({
      level: 'info',
      category: 'Incomplete',
      message: `Missing prescription details: ${missing.join(', ')}.`,
    });
  }

  if (!medLower) return warnings;

  // 2. Known allergy conflict check
  if (patient && patient.knownAllergies.length > 0) {
    for (const rawAllergy of patient.knownAllergies) {
      const allergy = rawAllergy.toLowerCase();
      if (allergy === 'none' || allergy === 'no known allergies') continue;

      const directMatch = medLower.includes(allergy) || ingLower.includes(allergy);
      const crossReactive = Object.entries(ALLERGY_CROSS_REACTIVITY).some(
        ([group, drugs]) =>
          allergy.includes(group) &&
          drugs.some((d) => medLower.includes(d) || ingLower.includes(d)),
      );

      if (directMatch || crossReactive) {
        warnings.push({
          level: 'critical',
          category: 'Allergy',
          message: `Potential allergy conflict: Patient has documented "${rawAllergy}" allergy, which conflicts with ${candidate.medicineName}.`,
        });
      }
    }
  }

  // 3. Duplicate active ingredient check
  for (const rx of activePrescriptions) {
    if (rx.verificationStatus === 'Discontinued') continue;
    const existingIng = (rx.activeIngredient || rx.medicineName).toLowerCase();
    const existingMed = rx.medicineName.toLowerCase();
    if (
      (ingLower && existingIng && (existingIng === ingLower || existingIng.includes(ingLower) || ingLower.includes(existingIng))) ||
      existingMed === medLower
    ) {
      warnings.push({
        level: 'warning',
        category: 'Duplicate',
        message: `Duplicate active ingredient: "${rx.medicineName}" (${rx.dosage} ${rx.frequency}) is already active for this patient.`,
      });
    }
  }

  // 4. Potential drug-drug interactions
  for (const rx of activePrescriptions) {
    if (rx.verificationStatus === 'Discontinued') continue;
    const existing = `${rx.medicineName} ${rx.activeIngredient}`.toLowerCase();
    const current = `${medLower} ${ingLower}`;

    for (const rule of INTERACTION_RULES) {
      const currentInA = rule.drugA.some((d) => current.includes(d));
      const existingInB = rule.drugB.some((d) => existing.includes(d));
      const currentInB = rule.drugB.some((d) => current.includes(d));
      const existingInA = rule.drugA.some((d) => existing.includes(d));

      if ((currentInA && existingInB) || (currentInB && existingInA)) {
        warnings.push({
          level: rule.severity,
          category: 'Interaction',
          message: `Potential interaction with active "${rx.medicineName}": ${rule.reason}`,
        });
      }
    }
  }

  return warnings;
}

export interface NurseRecommendation {
  nurse: StaffAccount;
  assignedCount: number;
  workloadLabel: 'Low' | 'Balanced' | 'High' | 'Overloaded';
  score: number;
  reasons: string[];
  recommended: boolean;
}

/**
 * Advisory AI Nurse Assignment Recommender.
 * Ranks nurses using ward allocation, shift availability, current patient workload,
 * and clinical experience. Head Nurse retains final assignment decision.
 */
export function recommendNursesForAdmission(params: {
  admission: Admission;
  nurses: StaffAccount[];
  activeAdmissions: Admission[];
}): NurseRecommendation[] {
  const { admission, nurses, activeAdmissions } = params;

  const scored = nurses
    .filter((n) => n.role === 'nurse' && n.status === 'Active')
    .map((nurse) => {
      const assignedCount = activeAdmissions.filter(
        (a) => a.assignedNurseId === nurse.id && a.status !== 'Discharged',
      ).length;

      let workloadLabel: NurseRecommendation['workloadLabel'] = 'Low';
      if (assignedCount >= 5) workloadLabel = 'Overloaded';
      else if (assignedCount >= 3) workloadLabel = 'High';
      else if (assignedCount >= 2) workloadLabel = 'Balanced';

      let score = 50;
      const reasons: string[] = [];

      // Ward alignment
      if (nurse.assignedWardId === admission.wardId) {
        score += 28;
        reasons.push(`Assigned to ${admission.wardName}`);
      } else {
        reasons.push('Cross-ward coverage');
      }

      // Availability
      if (nurse.availability === 'Available') {
        score += 20;
        reasons.push('Currently available on shift');
      } else if (nurse.availability === 'On Rounds') {
        score += 8;
        reasons.push('On ward rounds');
      } else {
        score -= 25;
        reasons.push(`Status: ${nurse.availability}`);
      }

      // Workload penalty
      score -= assignedCount * 10;
      reasons.push(`Current load: ${assignedCount} patient(s) (${workloadLabel})`);

      // Experience bonus
      const exp = nurse.experienceYears ?? 2;
      score += Math.min(exp, 10) * 1.5;
      reasons.push(`${exp} yrs clinical experience`);

      return {
        nurse,
        assignedCount,
        workloadLabel,
        score: Math.max(0, Math.round(score)),
        reasons,
        recommended: false,
      };
    })
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    scored[0].recommended = true;
  }

  return scored;
}
