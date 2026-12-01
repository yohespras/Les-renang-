import {
  AttendanceRecord,
  ClassPricingPackage,
  PaymentRecord,
  Student,
} from '../types';
import { getClassDefaultQuota, getEffectiveStudentQuota } from '../data/mockData';

export interface PaymentCycleAllocation {
  payment: PaymentRecord;
  cycleNumber: number; // 1-based index across 'lunas' invoices (oldest -> newest)
  cycleQuota: number;
  usedSessions: number;
  remainingSessions: number;
  isCompleted: boolean;
  isNewPeriod: boolean; // usedSessions === 0 && !isCompleted
  isActiveCycle: boolean; // first non-completed 'lunas' invoice
  percentUsed: number;
  attendanceRecords: AttendanceRecord[];
  manualSessionsUsed: number;
}

export interface StudentCycleSummary {
  student: Student;
  lunasAllocations: PaymentCycleAllocation[];
  allocationByPaymentId: Record<string, PaymentCycleAllocation>;
  totalExecutedAllTime: number;
  totalCapacityAllTime: number;
  totalRemainingAllTime: number;
  uninvoicedInitialQuota: number;
  uninvoicedUsedSessions: number;
  activeCycle: PaymentCycleAllocation | null;
  activeCycleQuota: number;
  activeCycleUsed: number;
  activeCycleRemaining: number;
  activeCycleAttendanceRecords: AttendanceRecord[];
  activeCyclePaymentDate?: string;
  activeCycleInvoiceNumber?: string;
  activeCycleNumber: number;
  isActiveCycleDepleted: boolean;
  upcomingPaidCyclesCount: number;
  upcomingPaidSessionsCount: number;
}

/**
 * Parse session count from package name such as:
 * "Iuran Bulanan Kelas Dasar (8 Pertemuan)" -> 8
 * "Paket 12 Sesi" -> 12
 */
export function parseSessionsFromPackageName(packageName?: string): number | null {
  if (!packageName) return null;
  const match = packageName.match(/(\d+)\s*(?:x\s*)?(?:pertemuan|sesi)/i);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

/**
 * Resolve total session quota covered by a single PaymentRecord.
 */
export function resolvePaymentCycleQuota(
  payment: PaymentRecord,
  student?: Student,
  pricingPackages?: ClassPricingPackage[]
): number {
  if (typeof payment.sessionsToAdd === 'number' && payment.sessionsToAdd > 0) {
    return payment.sessionsToAdd;
  }
  const fromName = parseSessionsFromPackageName(payment.packageName);
  if (fromName && fromName > 0) {
    return fromName;
  }
  return getClassDefaultQuota(payment.roleClass || student?.roleClass || 'dasar', pricingPackages);
}

/**
 * Strictly filter 'hadir' attendance logs belonging to a specific student,
 * sorted chronologically oldest -> newest.
 */
export function getStudentPresentAttendances(
  student: Student,
  attendances: AttendanceRecord[]
): AttendanceRecord[] {
  const logs = attendances.filter((a) => {
    const isPresent = a.status === 'hadir' || !a.status;
    if (!isPresent) return false;

    if (a.studentId) {
      return a.studentId === student.id;
    }
    if (a.studentBarcode && student.barcode) {
      return (
        a.studentBarcode.trim().toUpperCase() === student.barcode.trim().toUpperCase() &&
        a.studentName?.trim().toLowerCase() === student.name?.trim().toLowerCase()
      );
    }
    return (
      !!a.studentName &&
      a.studentName.trim().toLowerCase() === student.name?.trim().toLowerCase()
    );
  });

  return [...logs].sort((a, b) => {
    const cmp = `${a.dateStr} ${a.timeStr || '00:00'}`.localeCompare(
      `${b.dateStr} ${b.timeStr || '00:00'}`
    );
    if (cmp !== 0) return cmp;
    return (a.id || '').localeCompare(b.id || '', undefined, { numeric: true });
  });
}

/**
 * Filter payments belonging to a specific student.
 */
export function getStudentPaymentsList(
  student: Student,
  payments: PaymentRecord[]
): PaymentRecord[] {
  return payments.filter(
    (p) =>
      p.studentId === student.id ||
      (!p.studentId &&
        !!p.studentName &&
        p.studentName.trim().toLowerCase() === student.name.trim().toLowerCase())
  );
}

/**
 * Sort 'lunas' invoices chronologically oldest -> newest so earlier periods
 * are fulfilled independently and never mixed with newer renewal periods.
 */
export function sortPaymentsChronologicalAsc(payments: PaymentRecord[]): PaymentRecord[] {
  return [...payments].sort((a, b) => {
    const dateA = a.paymentDate || a.dueDate || '';
    const dateB = b.paymentDate || b.dueDate || '';
    const dateCmp = dateA.localeCompare(dateB);
    if (dateCmp !== 0) return dateCmp;

    const invCmp = (a.invoiceNumber || '').localeCompare(b.invoiceNumber || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (invCmp !== 0) return invCmp;

    return (a.id || '').localeCompare(b.id || '', undefined, { numeric: true });
  });
}

/**
 * Compute isolated per-invoice cycle allocations & current active billing cycle
 * for a student. Once an older 'lunas' invoice's quota is fulfilled (e.g. 8/8),
 * it stays completed/locked and newer attendances/payments roll cleanly onto the next invoice.
 */
export function getStudentCycleSummary(
  student: Student,
  allPayments: PaymentRecord[],
  allAttendances: AttendanceRecord[],
  pricingPackages?: ClassPricingPackage[]
): StudentCycleSummary {
  const presentLogs = getStudentPresentAttendances(student, allAttendances);
  const manualExecuted =
    typeof student.manualExecutedSessions === 'number' && student.manualExecutedSessions >= 0
      ? student.manualExecutedSessions
      : 0;
  const totalExecutedAllTime = Math.max(presentLogs.length, manualExecuted);
  const extraManual = Math.max(0, totalExecutedAllTime - presentLogs.length);

  const studentPayments = getStudentPaymentsList(student, allPayments);
  const lunasChronological = sortPaymentsChronologicalAsc(
    studentPayments.filter((p) => p.status === 'lunas')
  );

  const effectiveStudentTotal = getEffectiveStudentQuota(student, pricingPackages);

  if (lunasChronological.length === 0) {
    const remaining = Math.max(0, effectiveStudentTotal - totalExecutedAllTime);
    return {
      student,
      lunasAllocations: [],
      allocationByPaymentId: {},
      totalExecutedAllTime,
      totalCapacityAllTime: effectiveStudentTotal,
      totalRemainingAllTime: remaining,
      uninvoicedInitialQuota: effectiveStudentTotal,
      uninvoicedUsedSessions: Math.min(effectiveStudentTotal, totalExecutedAllTime),
      activeCycle: null,
      activeCycleQuota: effectiveStudentTotal,
      activeCycleUsed: totalExecutedAllTime,
      activeCycleRemaining: remaining,
      activeCycleAttendanceRecords: presentLogs,
      activeCyclePaymentDate: student.joinedDate,
      activeCycleNumber: 1,
      isActiveCycleDepleted: remaining <= 0,
      upcomingPaidCyclesCount: 0,
      upcomingPaidSessionsCount: 0,
    };
  }

  const cycleQuotas = lunasChronological.map((p) =>
    resolvePaymentCycleQuota(p, student, pricingPackages)
  );
  const totalPaidByInvoices = cycleQuotas.reduce((sum, q) => sum + q, 0);

  // If student already had an initial quota from registration BEFORE any renewal invoice
  // (e.g. student.totalQuota = 16 after 1 renewal invoice of 8 sessions),
  // preserve that uninvoiced initial period so renewal invoices start fresh at 0.
  const uninvoicedInitialQuota = Math.max(0, effectiveStudentTotal - totalPaidByInvoices);
  const totalCapacityAllTime = Math.max(effectiveStudentTotal, totalPaidByInvoices);

  let remainingManual = extraManual;
  let logCursor = 0;

  // Consume uninvoiced initial period first (if any)
  const uninvoicedUsedSessions = Math.min(uninvoicedInitialQuota, totalExecutedAllTime);
  if (uninvoicedUsedSessions > 0) {
    const manualUsedHere = Math.min(remainingManual, uninvoicedUsedSessions);
    remainingManual -= manualUsedHere;
    const logsNeededHere = uninvoicedUsedSessions - manualUsedHere;
    logCursor += logsNeededHere;
  }

  let totalAllocatedAfterInitial = uninvoicedUsedSessions;
  const allocations: PaymentCycleAllocation[] = [];
  const allocationByPaymentId: Record<string, PaymentCycleAllocation> = {};

  for (let i = 0; i < lunasChronological.length; i++) {
    const payment = lunasChronological[i];
    const cycleQuota = cycleQuotas[i];
    const availableSessionsForCycle = Math.max(0, totalExecutedAllTime - totalAllocatedAfterInitial);
    const usedSessions = Math.min(cycleQuota, availableSessionsForCycle);
    totalAllocatedAfterInitial += usedSessions;

    const manualSessionsUsed = Math.min(remainingManual, usedSessions);
    remainingManual -= manualSessionsUsed;
    const logsNeeded = usedSessions - manualSessionsUsed;
    const attendanceRecords = presentLogs.slice(logCursor, logCursor + logsNeeded);
    logCursor += logsNeeded;

    const remainingSessions = Math.max(0, cycleQuota - usedSessions);
    const isCompleted = remainingSessions <= 0;
    const percentUsed =
      cycleQuota > 0 ? Math.min(100, Math.round((usedSessions / cycleQuota) * 100)) : 0;

    const alloc: PaymentCycleAllocation = {
      payment,
      cycleNumber: i + 1,
      cycleQuota,
      usedSessions,
      remainingSessions,
      isCompleted,
      isNewPeriod: usedSessions === 0 && !isCompleted,
      isActiveCycle: false,
      percentUsed,
      attendanceRecords,
      manualSessionsUsed,
    };

    allocations.push(alloc);
    allocationByPaymentId[payment.id] = alloc;
  }

  // First non-completed invoice is the active cycle; if all paid invoices are completed,
  // use the most recent completed invoice as the current state (0 remaining).
  const firstOpenIdx = allocations.findIndex((a) => !a.isCompleted);
  const activeIdx = firstOpenIdx >= 0 ? firstOpenIdx : allocations.length - 1;

  if (firstOpenIdx >= 0) {
    allocations[firstOpenIdx].isActiveCycle = true;
  }

  const activeCycle = allocations[activeIdx];
  const totalRemainingAllTime = Math.max(0, totalCapacityAllTime - totalExecutedAllTime);

  const upcomingCycles =
    firstOpenIdx >= 0 ? allocations.slice(firstOpenIdx + 1) : [];
  const upcomingPaidCyclesCount = upcomingCycles.length;
  const upcomingPaidSessionsCount = upcomingCycles.reduce(
    (sum, c) => sum + c.remainingSessions,
    0
  );

  return {
    student,
    lunasAllocations: allocations,
    allocationByPaymentId,
    totalExecutedAllTime,
    totalCapacityAllTime,
    totalRemainingAllTime,
    uninvoicedInitialQuota,
    uninvoicedUsedSessions,
    activeCycle,
    activeCycleQuota: activeCycle.cycleQuota,
    activeCycleUsed: activeCycle.usedSessions,
    activeCycleRemaining: activeCycle.remainingSessions,
    activeCycleAttendanceRecords: activeCycle.attendanceRecords,
    activeCyclePaymentDate: activeCycle.payment.paymentDate,
    activeCycleInvoiceNumber: activeCycle.payment.invoiceNumber,
    activeCycleNumber: activeCycle.cycleNumber,
    isActiveCycleDepleted: totalRemainingAllTime <= 0,
    upcomingPaidCyclesCount,
    upcomingPaidSessionsCount,
  };
}
