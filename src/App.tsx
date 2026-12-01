import React, { useState, useEffect, useRef } from 'react';
import {
  UserRole,
  Student,
  AttendanceRecord,
  Coach,
  PoolSchedule,
  AuthUser,
  PaymentRecord,
  ClassPricingPackage,
  AcademyProfile,
  StudentRegistration,
  GalleryItem,
  BankAccountInfo,
  SessionCompletionNotification,
} from './types';
import {
  INITIAL_STUDENTS,
  INITIAL_COACHES,
  INITIAL_SCHEDULES,
  INITIAL_ATTENDANCE,
  INITIAL_PAYMENTS,
  INITIAL_REVENUE_TREND,
  INITIAL_APP_USERS,
  INITIAL_PRICING_PACKAGES,
  DEFAULT_ACADEMY_PROFILE,
  INITIAL_REGISTRATIONS,
  INITIAL_GALLERY_ITEMS,
  OFFICIAL_BANK_ACCOUNTS,
  getEffectiveStudentQuota,
} from './data/mockData';
import { Sidebar } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { BarcodeCard } from './components/BarcodeCard';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { LoginPage } from './components/LoginPage';
import { PublicProfilePage } from './components/PublicProfilePage';
import { AppFooter } from './components/AppFooter';
import { UniversalDownloadModal } from './components/UniversalDownloadModal';
import { PanelLeftOpen, Clock, CheckCircle2, X } from 'lucide-react';
import {
  initDailyAutoSaveScheduler,
  DailyMidnightSnapshot,
} from './services/dailyAutoSaveService';
import {
  getStudentCycleSummary,
  resolvePaymentCycleQuota,
} from './services/paymentCycleUtils';

// Dashboards per Class / Role
import { useFirestoreSync } from './hooks/useFirestoreSync';
import { AdminDashboard } from './components/dashboards/AdminDashboard';
import { CoachDashboard } from './components/dashboards/CoachDashboard';
import { StudentDashboard } from './components/dashboards/StudentDashboard';
import { DasarDashboard } from './components/dashboards/DasarDashboard';
import { PemulaDashboard } from './components/dashboards/PemulaDashboard';
import { PrestasiDashboard } from './components/dashboards/PrestasiDashboard';
import { PrivatDashboard } from './components/dashboards/PrivatDashboard';

export default function App() {
  // Ensure default admin user is present if local storage is completely empty
  if (typeof window !== 'undefined' && !localStorage.getItem('AQUA_APP_USERS')) {
    localStorage.setItem('AQUA_APP_USERS', JSON.stringify(INITIAL_APP_USERS));
  }

  // Real-time Cloud Firestore Synchronization State across devices
  

  // Theme state (Dark & Light)
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('AQUA_THEME');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Session Login Duration: 5 Minutes (300,000 ms)
  const SESSION_DURATION_MS = 5 * 60 * 1000;

  // Authentication State (checks 5-minute session validity on load)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    const saved = localStorage.getItem('AQUA_AUTH_USER');
    if (!saved) return null;
    const expiresAtStr = localStorage.getItem('AQUA_SESSION_EXPIRES_AT');
    if (expiresAtStr) {
      const expiresAt = parseInt(expiresAtStr, 10);
      if (!isNaN(expiresAt) && Date.now() >= expiresAt) {
        localStorage.removeItem('AQUA_AUTH_USER');
        localStorage.removeItem('AQUA_SESSION_EXPIRES_AT');
        return null;
      }
    } else {
      localStorage.setItem('AQUA_SESSION_EXPIRES_AT', String(Date.now() + SESSION_DURATION_MS));
    }
    return JSON.parse(saved);
  });

  const [sessionRemainingSeconds, setSessionRemainingSeconds] = useState<number>(300);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  // Active Role state
  const [currentRole, setCurrentRole] = useState<UserRole>(() => {
    return currentUser?.role || 'admin';
  });
  const [activeView, setActiveView] = useState<string>('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Desktop & Landscape Sidebar collapse state
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem('AQUA_SIDEBAR_OPEN');
    if (saved !== null) return saved === 'true';
    return true; // default open
  });

  const handleToggleSidebar = () => {
    if (window.innerWidth < 1024) {
      setMobileSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarOpen((prev) => {
        const next = !prev;
        localStorage.setItem('AQUA_SIDEBAR_OPEN', String(next));
        return next;
      });
    }
  };

  // Keyboard shortcut Ctrl+B / Cmd+B to toggle sidebar anytime
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleToggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Core Data State (persisted in localStorage)
  const [students, setStudents] = useState<Student[]>(() => {
    const saved = localStorage.getItem('AQUA_STUDENTS');
    return saved ? JSON.parse(saved) : INITIAL_STUDENTS;
  });

  const [attendances, setAttendances] = useState<AttendanceRecord[]>(() => {
    const saved = localStorage.getItem('AQUA_ATTENDANCES');
    return saved ? JSON.parse(saved) : INITIAL_ATTENDANCE;
  });

  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    const saved = localStorage.getItem('AQUA_PAYMENTS');
    return saved ? JSON.parse(saved) : INITIAL_PAYMENTS;
  });

  const [appUsers, setAppUsers] = useState<AuthUser[]>(() => {
    const saved = localStorage.getItem('AQUA_APP_USERS');
    return saved ? JSON.parse(saved) : INITIAL_APP_USERS;
  });

  const [pricingPackages, setPricingPackages] = useState<ClassPricingPackage[]>(() => {
    const saved = localStorage.getItem('AQUA_PRICING_PACKAGES');
    return saved ? JSON.parse(saved) : INITIAL_PRICING_PACKAGES;
  });

  const [sessionNotifications, setSessionNotifications] = useState<SessionCompletionNotification[]>(() => {
    const saved = localStorage.getItem('AQUA_SESSION_NOTIFICATIONS');
    return saved ? JSON.parse(saved) : [];
  });

  // Pre-login screen: 'profile' (Public Landing & Profile) or 'login' (Login Portal)
  const [preLoginView, setPreLoginView] = useState<'profile' | 'login'>('profile');

  // Academy Profile & CMS State (persisted in localStorage)
  const [academyProfile, setAcademyProfile] = useState<AcademyProfile>(() => {
    const saved = localStorage.getItem('AQUA_ACADEMY_PROFILE');
    return saved ? JSON.parse(saved) : DEFAULT_ACADEMY_PROFILE;
  });

  const handleUpdateAcademyProfile = (updated: AcademyProfile) => {
    setAcademyProfile(updated);
    localStorage.setItem('AQUA_ACADEMY_PROFILE', JSON.stringify(updated));
    try {
      window.dispatchEvent(new Event('aqua:profile-updated'));
    } catch (e) {}
    syncSaveAcademyProfile(updated);
  };

  // Sync browser tab & PWA title dynamically with academyProfile.name
  useEffect(() => {
    if (academyProfile?.name) {
      document.title = `${academyProfile.name} - Manajemen Les Renang & Absensi Barcode`;
    }
  }, [academyProfile?.name]);

  // Online Registrations State (persisted in localStorage)
  const [registrations, setRegistrations] = useState<StudentRegistration[]>(() => {
    const saved = localStorage.getItem('AQUA_REGISTRATIONS');
    return saved ? JSON.parse(saved) : INITIAL_REGISTRATIONS;
  });

  const handleAddRegistration = (newReg: StudentRegistration) => {
    const updated = [newReg, ...registrations];
    setRegistrations(updated);
    localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(updated));
    syncSaveRegistration(newReg);
  };

  const handleUpdateRegistration = (updatedReg: StudentRegistration) => {
    const updated = registrations.map((r) => (r.id === updatedReg.id ? updatedReg : r));
    setRegistrations(updated);
    localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(updated));
    syncSaveRegistration(updatedReg);
  };

  const handleDeleteRegistration = (regId: string) => {
    const updated = registrations.filter((r) => r.id !== regId);
    setRegistrations(updated);
    localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(updated));
    syncDeleteRegistration(regId);
  };

  // Galeri Latihan State (persisted in localStorage)
  const [galleryItems, setGalleryItems] = useState<GalleryItem[]>(() => {
    const saved = localStorage.getItem('AQUA_GALLERY_ITEMS');
    return saved ? JSON.parse(saved) : INITIAL_GALLERY_ITEMS;
  });

  const handleAddGalleryItem = (newItem: GalleryItem) => {
    const updated = [newItem, ...galleryItems];
    setGalleryItems(updated);
    localStorage.setItem('AQUA_GALLERY_ITEMS', JSON.stringify(updated));
    syncSaveGalleryItem(newItem);
  };

  const handleDeleteGalleryItem = (itemId: string) => {
    const updated = galleryItems.filter((g) => g.id !== itemId);
    setGalleryItems(updated);
    localStorage.setItem('AQUA_GALLERY_ITEMS', JSON.stringify(updated));
    syncDeleteGalleryItem(itemId);
  };

  const [coaches, setCoaches] = useState<Coach[]>(() => {
    const saved = localStorage.getItem('AQUA_COACHES');
    return saved ? JSON.parse(saved) : INITIAL_COACHES;
  });
  const [schedules] = useState<PoolSchedule[]>(INITIAL_SCHEDULES);

  // Rekening Bank Resmi Pembayaran (persisted in localStorage)
  const [bankAccounts, setBankAccounts] = useState<BankAccountInfo[]>(() => {
    const saved = localStorage.getItem('AQUA_BANK_ACCOUNTS');
    return saved ? JSON.parse(saved) : OFFICIAL_BANK_ACCOUNTS;
  });

  const handleAddBankAccount = (newAcc: BankAccountInfo) => {
    const updated = [...bankAccounts, newAcc];
    setBankAccounts(updated);
    localStorage.setItem('AQUA_BANK_ACCOUNTS', JSON.stringify(updated));
    syncSaveBankAccount(newAcc);
  };

  const handleUpdateBankAccount = (updatedAcc: BankAccountInfo) => {
    const updated = bankAccounts.map((b) => (b.id === updatedAcc.id ? updatedAcc : b));
    setBankAccounts(updated);
    localStorage.setItem('AQUA_BANK_ACCOUNTS', JSON.stringify(updated));
    syncSaveBankAccount(updatedAcc);
  };

  
  // -------------------------------------------------------------
  // Real-time Cloud Firestore Synchronization across All Devices (Mobile, Tablet, Desktop)
  // -------------------------------------------------------------
  const {
    isCloudSynced,
    syncSaveUser,
    syncDeleteUser,
    syncSaveStudent,
    syncDeleteStudent,
    syncSaveCoach,
    syncDeleteCoach,
    syncSaveAttendance,
    syncDeleteAttendance,
    syncSavePayment,
    syncDeletePayment,
    syncSaveBankAccount,
    syncDeleteBankAccount,
    syncSaveRegistration,
    syncDeleteRegistration,
    syncSavePricingPackage,
    syncDeletePricingPackage,
    syncSaveAcademyProfile,
    syncSaveGalleryItem,
    syncDeleteGalleryItem,
    syncSaveSessionNotification,
    syncDeleteSessionNotification,
  } = useFirestoreSync({
    appUsers,
    setAppUsers,
    students,
    setStudents,
    coaches,
    setCoaches,
    attendances,
    setAttendances,
    payments,
    setPayments,
    pricingPackages,
    setPricingPackages,
    bankAccounts,
    setBankAccounts,
    registrations,
    setRegistrations,
    galleryItems,
    setGalleryItems,
    academyProfile,
    setAcademyProfile,
    sessionNotifications,
    setSessionNotifications,
  });

  const handleDeleteBankAccount = (accId: string) => {
    const updated = bankAccounts.filter((b) => b.id !== accId);
    setBankAccounts(updated);
    localStorage.setItem('AQUA_BANK_ACCOUNTS', JSON.stringify(updated));
    syncDeleteBankAccount(accId);
  };

  // Modals state
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isSheetsOpen, setIsSheetsOpen] = useState(false);
  const [barcodeCardModal, setBarcodeCardModal] = useState<any | null>(null);

  // Active student for student dashboards
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    return currentUser?.studentId || '';
  });

  // Daily 00:00 AutoSave Notification Toast
  const [autoSaveToast, setAutoSaveToast] = useState<{
    date: string;
    text: string;
  } | null>(null);

  // References for scheduler to access latest state without re-triggering timers
  const studentsRef = useRef(students);
  studentsRef.current = students;
  const attendancesRef = useRef(attendances);
  attendancesRef.current = attendances;

  // Initialize Daily 00:00 Auto-Save Engine
  useEffect(() => {
    const cleanup = initDailyAutoSaveScheduler(
      () => studentsRef.current,
      () => attendancesRef.current
    );

    const handleAutoSaveCompleted = (e: Event) => {
      const customEvent = e as CustomEvent<DailyMidnightSnapshot>;
      const snap = customEvent.detail;
      setAutoSaveToast({
        date: snap.date,
        text: `Simpan Otomatis Jam 00:00 Berhasil: ${snap.totalStudents} siswa & ${snap.todayAttendances} absensi tercatat (${snap.sheetsSyncStatus}).`,
      });
      setTimeout(() => setAutoSaveToast(null), 8000);
    };

    window.addEventListener('aqua:daily-autosave-completed', handleAutoSaveCompleted);

    return () => {
      cleanup();
      window.removeEventListener('aqua:daily-autosave-completed', handleAutoSaveCompleted);
    };
  }, []);

  // Apply theme to document
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('AQUA_THEME', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('AQUA_THEME', 'light');
    }
  }, [isDark]);

  const toggleTheme = () => {
    setIsDark((prev) => !prev);
  };

  // Filter students belonging to current role
  const studentsInCurrentRole = students.filter((s) => s.roleClass === currentRole);
  const matchedLoggedStudent =
    currentUser && currentUser.role !== 'admin' && currentUser.role !== 'pelatih'
      ? students.find(
          (s) =>
            (currentUser.studentId && s.id === currentUser.studentId) ||
            (currentUser.barcode && s.barcode.toLowerCase() === currentUser.barcode.toLowerCase()) ||
            s.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase()
        )
      : undefined;

  const currentStudent =
    matchedLoggedStudent ||
    studentsInCurrentRole.find((s) => s.id === selectedStudentId) ||
    students.find((s) => s.id === selectedStudentId) ||
    studentsInCurrentRole[0] ||
    students[0];

  // When switching role, ensure selectedStudentId matches student in that class
  const handleSelectRole = (role: UserRole) => {
    setCurrentRole(role);
    const inRole = students.filter((s) => s.roleClass === role);
    if (inRole.length > 0) {
      setSelectedStudentId(inRole[0].id);
    }
    setActiveView('overview');
  };

  // Extend 5-Minute Login Session
  const handleExtendSession = () => {
    if (!currentUser) return;
    const nextExpires = Date.now() + SESSION_DURATION_MS;
    localStorage.setItem('AQUA_SESSION_EXPIRES_AT', String(nextExpires));
    setSessionRemainingSeconds(300);
  };

  // Login Handler (Starts 5-Minute Session)
  const handleLoginSuccess = (user: AuthUser) => {
    const expiresAt = Date.now() + SESSION_DURATION_MS;
    localStorage.setItem('AQUA_SESSION_EXPIRES_AT', String(expiresAt));
    localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(user));
    setSessionRemainingSeconds(300);
    setSessionExpiredMessage(null);
    setCurrentUser(user);
    setCurrentRole(user.role);
    if (user.studentId) {
      setSelectedStudentId(user.studentId);
    } else {
      const inRole = students.filter((s) => s.roleClass === user.role);
      if (inRole.length > 0) {
        setSelectedStudentId(inRole[0].id);
      }
    }
    setActiveView('overview');
  };

  // Logout Handler
  const handleLogout = () => {
    localStorage.removeItem('AQUA_AUTH_USER');
    localStorage.removeItem('AQUA_SESSION_EXPIRES_AT');
    setCurrentUser(null);
  };

  // 5-Minute Session Countdown & Automatic Logout Effect
  useEffect(() => {
    if (!currentUser) return;

    // Ensure expiration timestamp exists
    if (!localStorage.getItem('AQUA_SESSION_EXPIRES_AT')) {
      localStorage.setItem('AQUA_SESSION_EXPIRES_AT', String(Date.now() + SESSION_DURATION_MS));
    }

    let lastActivityReset = 0;
    const refreshSessionOnActivity = () => {
      const now = Date.now();
      // Throttle activity resets to once every 10 seconds while user is actively interacting
      if (now - lastActivityReset > 10000) {
        lastActivityReset = now;
        const currentExp = parseInt(localStorage.getItem('AQUA_SESSION_EXPIRES_AT') || '0', 10);
        if (currentExp > now) {
          localStorage.setItem('AQUA_SESSION_EXPIRES_AT', String(now + SESSION_DURATION_MS));
        }
      }
    };

    window.addEventListener('mousedown', refreshSessionOnActivity);
    window.addEventListener('keydown', refreshSessionOnActivity);
    window.addEventListener('touchstart', refreshSessionOnActivity);

    const interval = setInterval(() => {
      const expiresAtStr = localStorage.getItem('AQUA_SESSION_EXPIRES_AT');
      const expiresAt = expiresAtStr ? parseInt(expiresAtStr, 10) : Date.now() + SESSION_DURATION_MS;
      const diffMs = expiresAt - Date.now();
      if (diffMs <= 0) {
        clearInterval(interval);
        localStorage.removeItem('AQUA_AUTH_USER');
        localStorage.removeItem('AQUA_SESSION_EXPIRES_AT');
        setCurrentUser(null);
        setPreLoginView('login');
        setSessionExpiredMessage(
          'Sesi login 5 menit Anda telah berakhir secara otomatis demi keamanan akun. Silakan login kembali.'
        );
      } else {
        setSessionRemainingSeconds(Math.ceil(diffMs / 1000));
      }
    }, 1000);

    return () => {
      clearInterval(interval);
      window.removeEventListener('mousedown', refreshSessionOnActivity);
      window.removeEventListener('keydown', refreshSessionOnActivity);
      window.removeEventListener('touchstart', refreshSessionOnActivity);
    };
  }, [currentUser]);

  // Otomatis sinkronisasi currentUser saat appUsers diperbarui dari Cloud Firestore
  useEffect(() => {
    if (!currentUser) return;
    const freshUser = appUsers.find(
      (u) =>
        u.id === currentUser.id ||
        (currentUser.barcode && u.barcode === currentUser.barcode) ||
        (currentUser.username && u.username?.toLowerCase() === currentUser.username.toLowerCase())
    );
    if (freshUser && freshUser.avatarUrl && freshUser.avatarUrl !== currentUser.avatarUrl) {
      const updated = {
        ...currentUser,
        avatarUrl: freshUser.avatarUrl,
        name: freshUser.name || currentUser.name,
      };
      setCurrentUser(updated);
      try {
        localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updated));
      } catch (e) {}
    }
  }, [appUsers]);

  // Handle Attendance Scan Recorded
  const handleAttendanceRecorded = (record: AttendanceRecord, updatedStudent?: Student) => {
    setAttendances((prev) => {
      const updatedAttendances = [record, ...prev];
      localStorage.setItem('AQUA_ATTENDANCES', JSON.stringify(updatedAttendances));
      return updatedAttendances;
    });
    syncSaveAttendance(record);

    const isPresent = record.status === 'hadir' || !record.status;

    if (updatedStudent) {
      const syncedStudent: Student =
        isPresent && typeof updatedStudent.manualExecutedSessions === 'number'
          ? { ...updatedStudent, manualExecutedSessions: updatedStudent.manualExecutedSessions + 1 }
          : updatedStudent;
      setStudents((prev) => {
        const updatedStudents = prev.map((s) => (s.id === syncedStudent.id ? syncedStudent : s));
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
        return updatedStudents;
      });
      syncSaveStudent(syncedStudent);
    } else if (isPresent) {
      // Input manual tanpa updatedStudent: kurangi kuota HANYA untuk siswa terkait
      setStudents((prev) => {
        const target =
          prev.find((s) => s.id === record.studentId) ||
          (record.studentBarcode
            ? prev.find(
                (s) =>
                  s.barcode === record.studentBarcode &&
                  s.name.trim().toLowerCase() === record.studentName.trim().toLowerCase()
              )
            : undefined);
        if (!target) return prev;
        const newRemaining = Math.max(0, (target.remainingQuota ?? target.totalQuota) - 1);
        const stUpdated: Student = {
          ...target,
          remainingQuota: newRemaining,
          ...(typeof target.manualExecutedSessions === 'number'
            ? { manualExecutedSessions: target.manualExecutedSessions + 1 }
            : {}),
        };
        const updatedStudents = prev.map((s) => (s.id === target.id ? stUpdated : s));
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
        syncSaveStudent(stUpdated);
        return updatedStudents;
      });
    }
  };

  // Update attendance record
  const handleUpdateAttendance = (updatedRecord: AttendanceRecord) => {
    const prevRecord = attendances.find((a) => a.id === updatedRecord.id);
    setAttendances((prev) => {
      const updatedAttendances = prev.map((a) =>
        a.id === updatedRecord.id ? updatedRecord : a
      );
      localStorage.setItem('AQUA_ATTENDANCES', JSON.stringify(updatedAttendances));
      return updatedAttendances;
    });
    syncSaveAttendance(updatedRecord);

    // If status changed from/to 'hadir', adjust student quota & manualExecutedSessions
    if (prevRecord && prevRecord.status !== updatedRecord.status) {
      setStudents((prev) => {
        const student = prev.find((s) => s.id === updatedRecord.studentId);
        if (!student) return prev;
        let newRemaining = student.remainingQuota;
        let nextManual = student.manualExecutedSessions;
        if (prevRecord.status === 'hadir' && updatedRecord.status !== 'hadir') {
          newRemaining = Math.min(student.totalQuota, (student.remainingQuota ?? 0) + 1);
          if (typeof nextManual === 'number') nextManual = Math.max(0, nextManual - 1);
        } else if (prevRecord.status !== 'hadir' && updatedRecord.status === 'hadir') {
          newRemaining = Math.max(0, (student.remainingQuota ?? student.totalQuota) - 1);
          if (typeof nextManual === 'number') nextManual = nextManual + 1;
        }
        const updatedStudent: Student = {
          ...student,
          remainingQuota: newRemaining,
          ...(typeof nextManual === 'number' ? { manualExecutedSessions: nextManual } : {}),
        };
        const updatedStudents = prev.map((s) => (s.id === student.id ? updatedStudent : s));
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
        syncSaveStudent(updatedStudent);
        return updatedStudents;
      });
    }
  };

  // Delete attendance record
  const handleDeleteAttendance = (attendanceId: string) => {
    const recordToDelete = attendances.find((a) => a.id === attendanceId);
    if (!recordToDelete) return;

    setAttendances((prev) => {
      const updatedAttendances = prev.filter((a) => a.id !== attendanceId);
      localStorage.setItem('AQUA_ATTENDANCES', JSON.stringify(updatedAttendances));
      return updatedAttendances;
    });
    syncDeleteAttendance(attendanceId);

    // If deleted record was 'hadir', restore quota for student & decrement manualExecutedSessions
    if (recordToDelete.status === 'hadir' || !recordToDelete.status) {
      setStudents((prev) => {
        const student = prev.find((s) => s.id === recordToDelete.studentId);
        if (!student) return prev;
        const updatedStudent: Student = {
          ...student,
          remainingQuota: Math.min(student.totalQuota, (student.remainingQuota ?? 0) + 1),
          ...(typeof student.manualExecutedSessions === 'number'
            ? { manualExecutedSessions: Math.max(0, student.manualExecutedSessions - 1) }
            : {}),
        };
        const updatedStudents = prev.map((s) => (s.id === student.id ? updatedStudent : s));
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
        syncSaveStudent(updatedStudent);
        return updatedStudents;
      });
    }
  };

  // Direct edit of total attendance and quota for a student
  const handleUpdateTotalAttendance = (
    studentId: string,
    executedSessions: number,
    totalQuota: number,
    remainingQuota: number
  ) => {
    const student = students.find((s) => s.id === studentId);
    if (!student) return;

    const updatedStudent: Student = {
      ...student,
      totalQuota,
      remainingQuota,
      manualExecutedSessions: executedSessions,
    };
    const updatedStudents = students.map((s) => (s.id === student.id ? updatedStudent : s));
    setStudents(updatedStudents);
    localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
    syncSaveStudent(updatedStudent);
  };

  // Reset all attendance logs for a student
  const handleResetStudentAttendance = (studentId: string) => {
    const student = students.find((s) => s.id === studentId);
    if (!student) return;

    const studentLogs = attendances.filter((a) => a.studentId === studentId);
    const updatedAttendances = attendances.filter((a) => a.studentId !== studentId);
    setAttendances(updatedAttendances);
    localStorage.setItem('AQUA_ATTENDANCES', JSON.stringify(updatedAttendances));
    studentLogs.forEach((l) => syncDeleteAttendance(l.id));

    // Restore full quota
    const updatedStudent: Student = {
      ...student,
      remainingQuota: student.totalQuota,
      manualExecutedSessions: 0,
    };
    const updatedStudents = students.map((s) => (s.id === student.id ? updatedStudent : s));
    setStudents(updatedStudents);
    localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
    syncSaveStudent(updatedStudent);
  };

  // Add new student (otomatis buat akun login di Manajemen User)
  const handleAddStudent = (
    newStudent: Student,
    customAuth?: { username?: string; password?: string }
  ) => {
    const updated = [newStudent, ...students];
    setStudents(updated);
    localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updated));
    syncSaveStudent(newStudent);

    // OTOMATIS: Buat akun login siswa di Manajemen User
    const existingUser = appUsers.find(
      (u) => u.studentId === newStudent.id || (u.barcode && u.barcode === newStudent.barcode)
    );

    if (!existingUser) {
      let finalUsername = '';
      if (customAuth?.username && customAuth.username.trim()) {
        finalUsername = customAuth.username.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
      } else {
        const cleanName = newStudent.name.trim().toLowerCase();
        const parts = cleanName.split(/\s+/).filter(Boolean);
        const first = (parts[0] || 'siswa').replace(/[^a-z0-9]/g, '');
        const second = parts[1] ? parts[1].replace(/[^a-z0-9]/g, '') : '';
        const baseCandidate = second ? `${first}_${second}` : first;
        let candidate = baseCandidate || 'siswa';
        let suffix = 1;
        while (appUsers.some((u) => u.username?.toLowerCase() === candidate.toLowerCase())) {
          candidate = `${baseCandidate}${suffix}`;
          suffix++;
        }
        finalUsername = candidate;
      }

      const finalPassword =
        customAuth?.password && customAuth.password.trim()
          ? customAuth.password.trim()
          : 'siswa123';

      const newUser: AuthUser = {
        id: `usr-std-${newStudent.id.replace(/[^a-zA-Z0-9]/g, '')}`,
        name: newStudent.name,
        username: finalUsername,
        password: finalPassword,
        email: `${finalUsername}@aquaflow.id`,
        role: newStudent.roleClass,
        phone: newStudent.phone,
        studentId: newStudent.id,
        barcode: newStudent.barcode,
        avatarUrl: newStudent.avatarUrl,
      };

      const updatedUsers = [newUser, ...appUsers];
      setAppUsers(updatedUsers);
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
      syncSaveUser(newUser);
    }
  };

  // Auto-sync: Pastikan setiap murid di Manajemen Profil Peserta selalu memiliki akun login di Manajemen User
  useEffect(() => {
    if (students.length === 0) return;

    setAppUsers((prevUsers) => {
      let hasNew = false;
      let updatedUsers = [...prevUsers];
      const newlyCreated: AuthUser[] = [];

      students.forEach((st) => {
        const exists = updatedUsers.some(
          (u) => u.studentId === st.id || (u.barcode && u.barcode === st.barcode)
        );
        if (!exists) {
          hasNew = true;
          const cleanName = st.name.trim().toLowerCase();
          const parts = cleanName.split(/\s+/).filter(Boolean);
          const first = (parts[0] || 'siswa').replace(/[^a-z0-9]/g, '');
          const second = parts[1] ? parts[1].replace(/[^a-z0-9]/g, '') : '';
          const baseCandidate = second ? `${first}_${second}` : first;
          let candidate = baseCandidate || 'siswa';
          let suffix = 1;
          while (updatedUsers.some((u) => u.username?.toLowerCase() === candidate.toLowerCase())) {
            candidate = `${baseCandidate}${suffix}`;
            suffix++;
          }

          const newUser: AuthUser = {
            id: `usr-std-${st.id.replace(/[^a-zA-Z0-9]/g, '')}`,
            name: st.name,
            username: candidate,
            password: 'siswa123',
            email: `${candidate}@aquaflow.id`,
            role: st.roleClass,
            phone: st.phone,
            studentId: st.id,
            barcode: st.barcode,
            avatarUrl: st.avatarUrl,
          };
          updatedUsers = [newUser, ...updatedUsers];
          newlyCreated.push(newUser);
        }
      });

      if (hasNew) {
        localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
        newlyCreated.forEach((u) => syncSaveUser(u));
        return updatedUsers;
      }
      return prevUsers;
    });
  }, [students]);

  // Add new coach (otomatis buat barcode AQUA-CCH-10X, username, password coach123, dan akun login di Manajemen User)
  const handleAddCoach = (
    newCoach: Coach,
    customAuth?: { username?: string; password?: string }
  ) => {
    // 1. Otomatis buat barcode pelatih unik jika belum ada
    let barcode = newCoach.barcode;
    if (!barcode || !barcode.trim()) {
      const existingCoachNums = coaches
        .map((c) => {
          const m = c.barcode?.match(/AQUA-CCH-(\d+)/);
          return m ? parseInt(m[1], 10) : 0;
        })
        .filter((n) => n > 0);
      const nextNum = existingCoachNums.length > 0 ? Math.max(...existingCoachNums) + 1 : 101;
      barcode = `AQUA-CCH-${nextNum}`;
    }

    const coachWithBarcode: Coach = {
      ...newCoach,
      barcode,
    };

    const updatedCoaches = [coachWithBarcode, ...coaches];
    setCoaches(updatedCoaches);
    localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
    syncSaveCoach(coachWithBarcode);

    // 2. OTOMATIS: Buat akun login pelatih di Manajemen User
    const existingUser = appUsers.find(
      (u) =>
        (u.coachId && u.coachId === coachWithBarcode.id) ||
        (u.barcode && u.barcode === coachWithBarcode.barcode) ||
        (u.role === 'pelatih' && u.name.toLowerCase() === coachWithBarcode.name.toLowerCase())
    );

    if (!existingUser) {
      let finalUsername = '';
      if (customAuth?.username && customAuth.username.trim()) {
        finalUsername = customAuth.username
          .trim()
          .toLowerCase()
          .replace(/\s+/g, '_')
          .replace(/[^a-z0-9_]/g, '');
      } else {
        const cleanName = coachWithBarcode.name.trim().toLowerCase();
        const parts = cleanName.split(/\s+/).filter(Boolean);
        const first = (parts[0] || 'coach').replace(/[^a-z0-9]/g, '');
        const second = parts[1] ? parts[1].replace(/[^a-z0-9]/g, '') : '';
        const baseCandidate = second ? `${first}_${second}` : (first.startsWith('coach') ? first : `coach_${first}`);
        let candidate = baseCandidate || 'coach';
        let suffix = 1;
        while (appUsers.some((u) => u.username?.toLowerCase() === candidate.toLowerCase())) {
          candidate = `${baseCandidate}${suffix}`;
          suffix++;
        }
        finalUsername = candidate;
      }

      const finalPassword =
        customAuth?.password && customAuth.password.trim()
          ? customAuth.password.trim()
          : 'coach123';

      const newUser: AuthUser = {
        id: `usr-cch-${coachWithBarcode.id.replace(/[^a-zA-Z0-9]/g, '') || Date.now()}`,
        name: coachWithBarcode.name,
        username: finalUsername,
        password: finalPassword,
        email: coachWithBarcode.email || `${finalUsername}@aquaflow.id`,
        role: 'pelatih',
        phone: coachWithBarcode.phone,
        coachId: coachWithBarcode.id,
        barcode: coachWithBarcode.barcode,
        avatarUrl: coachWithBarcode.avatarUrl,
      };

      const updatedUsers = [newUser, ...appUsers];
      setAppUsers(updatedUsers);
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
      syncSaveUser(newUser);
    }
  };

  // Auto-sync: Pastikan setiap Pelatih di daftar pelatih selalu memiliki akun login di Manajemen User
  useEffect(() => {
    if (coaches.length === 0) return;

    setAppUsers((prevUsers) => {
      let hasNew = false;
      let updatedUsers = [...prevUsers];
      const newlyCreated: AuthUser[] = [];

      coaches.forEach((c, idx) => {
        const exists = updatedUsers.some(
          (u) =>
            (u.coachId && u.coachId === c.id) ||
            (u.barcode && u.barcode === c.barcode) ||
            (u.role === 'pelatih' && u.name.toLowerCase() === c.name.toLowerCase())
        );
        if (!exists) {
          hasNew = true;
          const cleanName = c.name.trim().toLowerCase();
          const parts = cleanName.split(/\s+/).filter(Boolean);
          const first = (parts[0] || 'coach').replace(/[^a-z0-9]/g, '');
          const second = parts[1] ? parts[1].replace(/[^a-z0-9]/g, '') : '';
          const baseCandidate = second ? `${first}_${second}` : (first.startsWith('coach') ? first : `coach_${first}`);
          let candidate = baseCandidate || 'coach';
          let suffix = 1;
          while (updatedUsers.some((u) => u.username?.toLowerCase() === candidate.toLowerCase())) {
            candidate = `${baseCandidate}${suffix}`;
            suffix++;
          }

          const fallbackBarcode = c.barcode || `AQUA-CCH-10${idx + 1}`;

          const newUser: AuthUser = {
            id: `usr-cch-${c.id.replace(/[^a-zA-Z0-9]/g, '') || Date.now()}`,
            name: c.name,
            username: candidate,
            password: 'coach123',
            email: c.email || `${candidate}@aquaflow.id`,
            role: 'pelatih',
            phone: c.phone,
            coachId: c.id,
            barcode: fallbackBarcode,
            avatarUrl: c.avatarUrl,
          };
          updatedUsers = [newUser, ...updatedUsers];
          newlyCreated.push(newUser);
        }
      });

      if (hasNew) {
        localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
        newlyCreated.forEach((u) => syncSaveUser(u));
        return updatedUsers;
      }
      return prevUsers;
    });
  }, [coaches]);

  // Auto-sync sebaliknya: Pastikan setiap akun ber-role 'pelatih' di Manajemen User selalu terdaftar di daftar coaches
  useEffect(() => {
    const coachUsers = appUsers.filter((u) => u.role === 'pelatih');
    if (coachUsers.length === 0) return;

    setCoaches((prevCoaches) => {
      let hasChanges = false;
      let updatedCoaches = [...prevCoaches];
      const newlyCreatedCoaches: Coach[] = [];

      coachUsers.forEach((u, idx) => {
        const existingIndex = updatedCoaches.findIndex(
          (c) =>
            (u.coachId && c.id === u.coachId) ||
            c.id === u.id ||
            (u.barcode && c.barcode === u.barcode) ||
            c.name.trim().toLowerCase() === u.name.trim().toLowerCase()
        );

        if (existingIndex === -1) {
          hasChanges = true;
          const newCoach: Coach = {
            id: u.coachId || `cch-${u.id.replace(/[^a-zA-Z0-9]/g, '')}`,
            barcode: u.barcode || `AQUA-CCH-10${updatedCoaches.length + idx + 1}`,
            name: u.name,
            specialty: 'Pelatih Renang Resmi Akademi',
            phone: u.phone || '08xxxxxxxxxx',
            email: u.email,
            avatarUrl:
              u.avatarUrl ||
              'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
            assignedClasses: ['dasar', 'pemula', 'prestasi', 'privat_4', 'privat_8', 'privat_12'],
            experienceYears: 3,
            certifications: ['Lisensi Pelatih Akuatik Nasional'],
          };
          updatedCoaches = [...updatedCoaches, newCoach];
          newlyCreatedCoaches.push(newCoach);
        }
      });

      if (hasChanges) {
        localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
        newlyCreatedCoaches.forEach((c) => syncSaveCoach(c));
        return updatedCoaches;
      }
      return prevCoaches;
    });
  }, [appUsers]);

  // Auto-sync: Pastikan assignedCoachId pada setiap siswa selalu sinkron dengan ID pelatih yang valid di Admin
  useEffect(() => {
    if (coaches.length === 0 || students.length === 0) return;

    let hasStudentCoachFix = false;
    const fixedStudents: Student[] = [];

    const nextStudents = students.map((st) => {
      // 1. Cek apakah assignedCoachId sudah cocok dengan salah satu id pelatih di coaches
      const exactMatch = coaches.find((c) => c.id === st.assignedCoachId);
      if (exactMatch) return st;

      // 2. Cek apakah assignedCoachId cocok dengan barcode, nama, atau userId pelatih
      const matchedByOther = coaches.find(
        (c) =>
          (c.barcode && c.barcode === st.assignedCoachId) ||
          c.name.trim().toLowerCase() === (st.assignedCoachId || '').trim().toLowerCase()
      );
      if (matchedByOther) {
        hasStudentCoachFix = true;
        const updatedSt = { ...st, assignedCoachId: matchedByOther.id };
        fixedStudents.push(updatedSt);
        return updatedSt;
      }

      // 3. Cek apakah cocok melalui akun user pelatih (appUsers)
      const matchedCoachUser = appUsers.find(
        (u) => u.role === 'pelatih' && (u.id === st.assignedCoachId || u.coachId === st.assignedCoachId)
      );
      if (matchedCoachUser) {
        const targetCoach = coaches.find(
          (c) =>
            c.id === matchedCoachUser.coachId ||
            (matchedCoachUser.barcode && c.barcode === matchedCoachUser.barcode) ||
            c.name.trim().toLowerCase() === matchedCoachUser.name.trim().toLowerCase()
        );
        if (targetCoach && targetCoach.id !== st.assignedCoachId) {
          hasStudentCoachFix = true;
          const updatedSt = { ...st, assignedCoachId: targetCoach.id };
          fixedStudents.push(updatedSt);
          return updatedSt;
        }
      }

      // 4. Jika assignedCoachId masih placeholder lama ('c1') atau kosong, otomatis sinkronkan ke pelatih pertama yang aktif di Admin
      if (!st.assignedCoachId || st.assignedCoachId === 'c1' || !coaches.some((c) => c.id === st.assignedCoachId)) {
        hasStudentCoachFix = true;
        const updatedSt = { ...st, assignedCoachId: coaches[0].id };
        fixedStudents.push(updatedSt);
        return updatedSt;
      }

      return st;
    });

    if (hasStudentCoachFix) {
      setStudents(nextStudents);
      localStorage.setItem('AQUA_STUDENTS', JSON.stringify(nextStudents));
      fixedStudents.forEach((s) => syncSaveStudent(s));
    }
  }, [coaches, students, appUsers]);

  // Delete coach
  const handleDeleteCoach = (coachId: string) => {
    if (window.confirm('Apakah Anda yakin ingin menghapus data pelatih ini? Akun login pengguna terkait di Manajemen User juga akan dihapus.')) {
      const updated = coaches.filter((c) => c.id !== coachId);
      setCoaches(updated);
      localStorage.setItem('AQUA_COACHES', JSON.stringify(updated));
      syncDeleteCoach(coachId);

      // Hapus juga akun user terkait di Manajemen User & Cloud Firestore
      const usersToDelete = appUsers.filter((u) => u.coachId === coachId);
      usersToDelete.forEach((u) => syncDeleteUser(u.id));

      setAppUsers((prev) => {
        const updatedUsers = prev.filter((u) => u.coachId !== coachId);
        localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
        return updatedUsers;
      });
    }
  };

  // Update existing student
  const handleUpdateStudent = (updatedStudent: Student) => {
    setStudents((prev) => {
      const updated = prev.map((s) => (s.id === updatedStudent.id ? updatedStudent : s));
      localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updated));
      return updated;
    });
    syncSaveStudent(updatedStudent);

    // Sinkronisasi data ke Manajemen User & Cloud Firestore
    setAppUsers((prev) => {
      let matchedUser: AuthUser | null = null;
      const updatedUsers = prev.map((u) => {
        if (u.studentId === updatedStudent.id || (u.barcode && u.barcode === updatedStudent.barcode)) {
          matchedUser = {
            ...u,
            name: updatedStudent.name,
            role: updatedStudent.roleClass,
            phone: updatedStudent.phone,
            avatarUrl: updatedStudent.avatarUrl,
          };
          return matchedUser;
        }
        return u;
      });
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
      if (matchedUser) {
        syncSaveUser(matchedUser);
      }
      return updatedUsers;
    });

    // Sinkronisasi ke sesi aktif currentUser jika merupakan siswa ini
    if (
      currentUser &&
      (currentUser.studentId === updatedStudent.id ||
        (currentUser.barcode && currentUser.barcode === updatedStudent.barcode))
    ) {
      const updatedCurr = {
        ...currentUser,
        name: updatedStudent.name,
        role: updatedStudent.roleClass,
        phone: updatedStudent.phone,
        avatarUrl: updatedStudent.avatarUrl,
      };
      setCurrentUser(updatedCurr);
      try {
        localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updatedCurr));
      } catch (e) {}
    }
  };

  // Delete student
  const handleDeleteStudent = (id: string) => {
    if (window.confirm('Apakah Anda yakin ingin menghapus siswa ini dari akademi? Akun login pengguna terkait di Manajemen User juga akan dihapus.')) {
      const updated = students.filter((s) => s.id !== id);
      setStudents(updated);
      localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updated));
      syncDeleteStudent(id);

      // Hapus juga akun user terkait di Manajemen User & Cloud Firestore
      const usersToDelete = appUsers.filter((u) => u.studentId === id);
      usersToDelete.forEach((u) => syncDeleteUser(u.id));

      setAppUsers((prev) => {
        const updatedUsers = prev.filter((u) => u.studentId !== id);
        localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
        return updatedUsers;
      });
    }
  };

  // Session Completion Notification Handlers
  const handleSendNotification = (notif: SessionCompletionNotification) => {
    setSessionNotifications((prev) => {
      const updated = [notif, ...prev];
      localStorage.setItem('AQUA_SESSION_NOTIFICATIONS', JSON.stringify(updated));
      return updated;
    });
    syncSaveSessionNotification(notif);
  };

  const handleMarkNotificationRead = (notifId: string) => {
    const readAt = new Date().toISOString();
    const target = sessionNotifications.find((n) => n.id === notifId);
    const updatedTarget: SessionCompletionNotification | null =
      target && target.status === 'unread'
        ? { ...target, status: 'read', readAt }
        : null;

    setSessionNotifications((prev) => {
      const updated = prev.map((n) =>
        n.id === notifId && n.status === 'unread'
          ? { ...n, status: 'read' as const, readAt }
          : n
      );
      localStorage.setItem('AQUA_SESSION_NOTIFICATIONS', JSON.stringify(updated));
      return updated;
    });

    if (updatedTarget) {
      syncSaveSessionNotification(updatedTarget);
    }
  };

  const handleDeleteNotification = (notifId: string) => {
    setSessionNotifications((prev) => {
      const updated = prev.filter((n) => n.id !== notifId);
      localStorage.setItem('AQUA_SESSION_NOTIFICATIONS', JSON.stringify(updated));
      return updated;
    });
    syncDeleteSessionNotification(notifId);
  };

  // Helper: Mark any pending/read completion notifications for this student as paid
  const markStudentNotificationsPaid = (studentId: string) => {
    const changedNotifs: SessionCompletionNotification[] = sessionNotifications
      .filter((n) => n.studentId === studentId && n.status !== 'paid')
      .map((n) => ({ ...n, status: 'paid' as const }));

    if (changedNotifs.length > 0) {
      setSessionNotifications((prev) => {
        const next = prev.map((n) =>
          n.studentId === studentId && n.status !== 'paid'
            ? { ...n, status: 'paid' as const }
            : n
        );
        localStorage.setItem('AQUA_SESSION_NOTIFICATIONS', JSON.stringify(next));
        return next;
      });
      changedNotifs.forEach((n) => syncSaveSessionNotification(n));
    }
  };

  // Helper: Re-sync student's totalQuota & remainingQuota after payment additions/changes
  const reconcileStudentQuotaOnPaymentChange = (
    studentId: string,
    prevPaymentsSnapshot: PaymentRecord[],
    nextPaymentsSnapshot: PaymentRecord[],
    deltaMode: 'add_lunas' | 'verify_lunas' | 'status_to_lunas' | 'recalculate',
    targetPayment?: PaymentRecord
  ) => {
    const st = students.find((s) => s.id === studentId);
    if (!st) return;

    const sessionsCount = targetPayment
      ? resolvePaymentCycleQuota(targetPayment, st, pricingPackages)
      : 0;
    const prevLunasForStudent = prevPaymentsSnapshot.filter(
      (p) => p.studentId === studentId && p.status === 'lunas' && (!targetPayment || p.id !== targetPayment.id)
    );
    const prevSummary = getStudentCycleSummary(st, prevPaymentsSnapshot, attendances, pricingPackages);
    const effectiveTotal = getEffectiveStudentQuota(st, pricingPackages);

    let nextTotalQuota = effectiveTotal;
    let nextRemainingQuota = prevSummary.totalRemainingAllTime;

    if (deltaMode === 'verify_lunas') {
      nextTotalQuota = effectiveTotal + sessionsCount;
      nextRemainingQuota = Math.max(0, prevSummary.totalRemainingAllTime + sessionsCount);
    } else if (deltaMode === 'add_lunas' || deltaMode === 'status_to_lunas') {
      const isRenewalOrDepleted =
        prevLunasForStudent.length >= 1 ||
        prevSummary.totalRemainingAllTime <= 0 ||
        (st.remainingQuota ?? 0) <= 0 ||
        Boolean(targetPayment?.proofUrl);

      if (isRenewalOrDepleted) {
        nextTotalQuota = effectiveTotal + sessionsCount;
        nextRemainingQuota = Math.max(0, prevSummary.totalRemainingAllTime + sessionsCount);
      } else {
        // First payment covering initial registration package
        nextTotalQuota = Math.max(effectiveTotal, sessionsCount);
        const afterSummary = getStudentCycleSummary(
          { ...st, totalQuota: nextTotalQuota },
          nextPaymentsSnapshot,
          attendances,
          pricingPackages
        );
        nextRemainingQuota = afterSummary.totalRemainingAllTime;
      }
    } else {
      const nextSummary = getStudentCycleSummary(st, nextPaymentsSnapshot, attendances, pricingPackages);
      nextTotalQuota = nextSummary.totalCapacityAllTime;
      nextRemainingQuota = nextSummary.totalRemainingAllTime;
    }

    const updatedStudent: Student = {
      ...st,
      totalQuota: nextTotalQuota,
      remainingQuota: nextRemainingQuota,
    };

    const updatedStudents = students.map((s) => (s.id === st.id ? updatedStudent : s));
    setStudents(updatedStudents);
    localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
    syncSaveStudent(updatedStudent);
  };

  // Add new payment
  const handleAddPayment = (newPayment: PaymentRecord) => {
    const st = students.find((s) => s.id === newPayment.studentId);
    const resolvedSessions = resolvePaymentCycleQuota(newPayment, st, pricingPackages);
    const normalizedPayment: PaymentRecord = {
      ...newPayment,
      sessionsToAdd: newPayment.sessionsToAdd && newPayment.sessionsToAdd > 0 ? newPayment.sessionsToAdd : resolvedSessions,
    };

    const updated = [normalizedPayment, ...payments];
    setPayments(updated);
    localStorage.setItem('AQUA_PAYMENTS', JSON.stringify(updated));
    syncSavePayment(normalizedPayment);

    if (normalizedPayment.status === 'lunas') {
      reconcileStudentQuotaOnPaymentChange(
        normalizedPayment.studentId,
        payments,
        updated,
        'add_lunas',
        normalizedPayment
      );
      markStudentNotificationsPaid(normalizedPayment.studentId);
    }
  };

  // Update payment status (e.g. mark lunas)
  const handleUpdatePaymentStatus = (paymentId: string, newStatus: 'lunas' | 'menunggu' | 'jatuh_tempo') => {
    const prevPayment = payments.find((p) => p.id === paymentId);
    if (!prevPayment) return;

    const st = students.find((s) => s.id === prevPayment.studentId);
    const resolvedSessions = resolvePaymentCycleQuota(prevPayment, st, pricingPackages);
    const updated = payments.map((p) =>
      p.id === paymentId
        ? {
            ...p,
            status: newStatus,
            sessionsToAdd: p.sessionsToAdd && p.sessionsToAdd > 0 ? p.sessionsToAdd : resolvedSessions,
          }
        : p
    );
    setPayments(updated);
    localStorage.setItem('AQUA_PAYMENTS', JSON.stringify(updated));

    const pUpdated = updated.find((p) => p.id === paymentId);
    if (pUpdated) {
      syncSavePayment(pUpdated);
      if (prevPayment.status !== 'lunas' && newStatus === 'lunas') {
        reconcileStudentQuotaOnPaymentChange(
          pUpdated.studentId,
          payments,
          updated,
          'status_to_lunas',
          pUpdated
        );
        markStudentNotificationsPaid(pUpdated.studentId);
      } else if (prevPayment.status === 'lunas' && newStatus !== 'lunas') {
        // Revert the quota added by this lunas invoice cleanly
        if (st) {
          const updatedTotal = Math.max(
            getEffectiveStudentQuota(
              { ...st, totalQuota: Math.max(0, (st.totalQuota || 0) - resolvedSessions) },
              pricingPackages
            ),
            updated
              .filter((p) => p.studentId === st.id && p.status === 'lunas')
              .reduce((sum, p) => sum + resolvePaymentCycleQuota(p, st, pricingPackages), 0)
          );
          const nextSummary = getStudentCycleSummary(
            { ...st, totalQuota: updatedTotal },
            updated,
            attendances,
            pricingPackages
          );
          const revertedStudent: Student = {
            ...st,
            totalQuota: nextSummary.totalCapacityAllTime,
            remainingQuota: nextSummary.totalRemainingAllTime,
          };
          const updatedStudents = students.map((s) => (s.id === st.id ? revertedStudent : s));
          setStudents(updatedStudents);
          localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
          syncSaveStudent(revertedStudent);
        }
      }
    }
  };

  // Verify uploaded transfer proof and recharge student sessions
  const handleVerifyPaymentProof = (paymentId: string) => {
    const payment = payments.find((p) => p.id === paymentId);
    if (!payment || payment.status === 'lunas') return;

    const st = students.find((s) => s.id === payment.studentId);
    const sessionsToAdd = resolvePaymentCycleQuota(payment, st, pricingPackages);

    const updatedPayments: PaymentRecord[] = payments.map((p) =>
      p.id === paymentId
        ? {
            ...p,
            status: 'lunas' as const,
            sessionsToAdd,
            verifiedAt: new Date().toISOString().split('T')[0],
            verifiedBy: currentUser?.name || 'Admin',
          }
        : p
    );
    setPayments(updatedPayments);
    localStorage.setItem('AQUA_PAYMENTS', JSON.stringify(updatedPayments));

    const pVer = updatedPayments.find((p) => p.id === paymentId);
    if (pVer) syncSavePayment(pVer);

    reconcileStudentQuotaOnPaymentChange(
      payment.studentId,
      payments,
      updatedPayments,
      'verify_lunas',
      pVer
    );
    markStudentNotificationsPaid(payment.studentId);
  };

  // Update payment details
  const handleUpdatePayment = (updatedPayment: PaymentRecord) => {
    const prevPayment = payments.find((p) => p.id === updatedPayment.id);
    const st = students.find((s) => s.id === updatedPayment.studentId);
    const resolvedSessions = resolvePaymentCycleQuota(updatedPayment, st, pricingPackages);
    const normalized: PaymentRecord = {
      ...updatedPayment,
      sessionsToAdd:
        updatedPayment.sessionsToAdd && updatedPayment.sessionsToAdd > 0
          ? updatedPayment.sessionsToAdd
          : resolvedSessions,
    };

    const updated = payments.map((p) => (p.id === normalized.id ? normalized : p));
    setPayments(updated);
    localStorage.setItem('AQUA_PAYMENTS', JSON.stringify(updated));
    syncSavePayment(normalized);

    if (prevPayment && prevPayment.status !== 'lunas' && normalized.status === 'lunas') {
      reconcileStudentQuotaOnPaymentChange(
        normalized.studentId,
        payments,
        updated,
        'status_to_lunas',
        normalized
      );
      markStudentNotificationsPaid(normalized.studentId);
    } else if (normalized.status === 'lunas' && st) {
      reconcileStudentQuotaOnPaymentChange(
        normalized.studentId,
        payments,
        updated,
        'recalculate',
        normalized
      );
    }
  };

  // Delete payment
  const handleDeletePayment = (paymentId: string) => {
    const target = payments.find((p) => p.id === paymentId);
    const updated = payments.filter((p) => p.id !== paymentId);
    setPayments(updated);
    localStorage.setItem('AQUA_PAYMENTS', JSON.stringify(updated));
    syncDeletePayment(paymentId);

    if (target && target.status === 'lunas') {
      const st = students.find((s) => s.id === target.studentId);
      if (st) {
        const deletedQuota = resolvePaymentCycleQuota(target, st, pricingPackages);
        const reducedTotal = Math.max(
          getEffectiveStudentQuota(
            { ...st, totalQuota: Math.max(0, (st.totalQuota || 0) - deletedQuota) },
            pricingPackages
          ),
          updated
            .filter((p) => p.studentId === st.id && p.status === 'lunas')
            .reduce((sum, p) => sum + resolvePaymentCycleQuota(p, st, pricingPackages), 0)
        );
        const nextSummary = getStudentCycleSummary(
          { ...st, totalQuota: reducedTotal },
          updated,
          attendances,
          pricingPackages
        );
        const nextStudent: Student = {
          ...st,
          totalQuota: nextSummary.totalCapacityAllTime,
          remainingQuota: nextSummary.totalRemainingAllTime,
        };
        const updatedStudents = students.map((s) => (s.id === st.id ? nextStudent : s));
        setStudents(updatedStudents);
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
        syncSaveStudent(nextStudent);
      }
    }
  };

  // Add new app user
  const handleAddUser = (newUser: AuthUser) => {
    const updated = [newUser, ...appUsers];
    setAppUsers(updated);
    localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updated));
    syncSaveUser(newUser);

    // Jika akun baru adalah pelatih, pastikan juga otomatis tercatat di data pelatih (coaches)
    if (newUser.role === 'pelatih') {
      const coachExists = coaches.some(
        (c) =>
          (newUser.coachId && c.id === newUser.coachId) ||
          (newUser.barcode && c.barcode === newUser.barcode) ||
          c.name.toLowerCase() === newUser.name.toLowerCase()
      );
      if (!coachExists) {
        let coachBarcode = newUser.barcode;
        if (!coachBarcode || !coachBarcode.trim()) {
          const existingNums = coaches
            .map((c) => {
              const m = c.barcode?.match(/AQUA-CCH-(\d+)/);
              return m ? parseInt(m[1], 10) : 0;
            })
            .filter((n) => n > 0);
          const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 101;
          coachBarcode = `AQUA-CCH-${nextNum}`;
        }

        const newCoach: Coach = {
          id: newUser.coachId || `cch-${Date.now().toString().slice(-5)}`,
          barcode: coachBarcode,
          name: newUser.name,
          specialty: 'Pelatih Renang Resmi (Semua Gaya Renang)',
          phone: newUser.phone || '08xxxxxxxxxx',
          email: newUser.email,
          avatarUrl: newUser.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
          assignedClasses: ['dasar', 'pemula', 'prestasi', 'privat_4', 'privat_8', 'privat_12'],
          experienceYears: 3,
          certifications: ['Lisensi Pelatih Akuatik Nasional'],
        };
        const updatedCoaches = [newCoach, ...coaches];
        setCoaches(updatedCoaches);
        localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
        syncSaveCoach(newCoach);
      }
    }
  };

  // Update app user
  const handleUpdateUser = (updatedUser: AuthUser) => {
    const updated = appUsers.map((u) => (u.id === updatedUser.id ? updatedUser : u));
    setAppUsers(updated);
    localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updated));
    syncSaveUser(updatedUser);
    if (currentUser && currentUser.id === updatedUser.id) {
      setCurrentUser(updatedUser);
      localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updatedUser));
    }
    // Sync with coaches list if this user is a coach
    if (updatedUser.role === 'pelatih' || updatedUser.coachId) {
      let targetCoach: Coach | null = null;
      const updatedCoaches = coaches.map((c) => {
        if (
          (updatedUser.coachId && c.id === updatedUser.coachId) ||
          (updatedUser.barcode && c.barcode === updatedUser.barcode) ||
          c.name.toLowerCase() === updatedUser.name.toLowerCase()
        ) {
          targetCoach = {
            ...c,
            name: updatedUser.name,
            avatarUrl: updatedUser.avatarUrl,
            barcode: updatedUser.barcode || c.barcode,
            email: updatedUser.email || c.email,
            phone: updatedUser.phone || c.phone,
          };
          return targetCoach;
        }
        return c;
      });
      setCoaches(updatedCoaches);
      try {
        localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
      } catch (e) {}
      if (targetCoach) {
        syncSaveCoach(targetCoach);
      }
    }

    // Sync with students list if this user is a student
    if (updatedUser.studentId || (updatedUser.barcode && updatedUser.barcode.startsWith('AQUA-STD'))) {
      let targetStudent: Student | null = null;
      const updatedStudents = students.map((s) => {
        if (
          (updatedUser.studentId && s.id === updatedUser.studentId) ||
          (updatedUser.barcode && s.barcode === updatedUser.barcode) ||
          s.name.toLowerCase() === updatedUser.name.toLowerCase()
        ) {
          targetStudent = {
            ...s,
            name: updatedUser.name,
            avatarUrl: updatedUser.avatarUrl,
            phone: updatedUser.phone || s.phone,
          };
          return targetStudent;
        }
        return s;
      });
      setStudents(updatedStudents);
      try {
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
      } catch (e) {}
      if (targetStudent) {
        syncSaveStudent(targetStudent);
      }
    }
  };

  // Avatar and Profile updates for all roles (Admin, Coaches, and Students)
  const handleUpdateAvatar = (newAvatarUrl: string) => {
    if (!currentUser) return;

    // 1. Update currentUser
    const updatedUser: AuthUser = { ...currentUser, avatarUrl: newAvatarUrl };
    setCurrentUser(updatedUser);
    try {
      localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updatedUser));
    } catch (e) {
      console.warn('Quota error saving AQUA_AUTH_USER:', e);
    }

    // 2. Update appUsers and PERSIST TO FIRESTORE
    let foundInAppUsers = false;
    const updatedUsers = appUsers.map((u) => {
      if (u.id === currentUser.id || (currentUser.barcode && u.barcode === currentUser.barcode)) {
        foundInAppUsers = true;
        return { ...u, avatarUrl: newAvatarUrl };
      }
      return u;
    });
    const finalUsers = foundInAppUsers ? updatedUsers : [updatedUser, ...updatedUsers];
    setAppUsers(finalUsers);
    try {
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(finalUsers));
    } catch (e) {
      console.warn('Quota error saving AQUA_APP_USERS:', e);
    }
    // SIMPAN KE CLOUD FIRESTORE AGAR PERSISTEN SETELAH LOGOUT & DI SEMUA PERANGKAT
    syncSaveUser(updatedUser);

    // 3. If coach, also sync coaches list and PERSIST TO FIRESTORE
    if (currentUser.role === 'pelatih' || currentUser.coachId) {
      let targetCoach: Coach | null = null;
      const updatedCoaches = coaches.map((c) => {
        if (
          (currentUser.coachId && c.id === currentUser.coachId) ||
          (currentUser.barcode && c.barcode === currentUser.barcode) ||
          c.name.toLowerCase() === currentUser.name.toLowerCase()
        ) {
          targetCoach = { ...c, avatarUrl: newAvatarUrl };
          return targetCoach;
        }
        return c;
      });
      setCoaches(updatedCoaches);
      try {
        localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
      } catch (e) {}
      if (targetCoach) {
        syncSaveCoach(targetCoach);
      }
    }

    // 4. If student, also sync students list and PERSIST TO FIRESTORE
    if (currentUser.studentId || (currentUser.barcode && currentUser.barcode.startsWith('AQUA-STD'))) {
      let targetStudent: Student | null = null;
      const updatedStudents = students.map((s) => {
        if (
          (currentUser.studentId && s.id === currentUser.studentId) ||
          (currentUser.barcode && s.barcode === currentUser.barcode) ||
          s.name.toLowerCase() === currentUser.name.toLowerCase()
        ) {
          targetStudent = { ...s, avatarUrl: newAvatarUrl };
          return targetStudent;
        }
        return s;
      });
      setStudents(updatedStudents);
      try {
        localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
      } catch (e) {}
      if (targetStudent) {
        syncSaveStudent(targetStudent);
      }
    }
  };

  const handleUpdateCoachAvatar = (newAvatarUrl: string, coachId: string) => {
    // 1. Update coaches state and PERSIST TO FIRESTORE
    let targetCoach: Coach | null = null;
    const updatedCoaches = coaches.map((c) => {
      if (c.id === coachId) {
        targetCoach = { ...c, avatarUrl: newAvatarUrl };
        return targetCoach;
      }
      return c;
    });
    setCoaches(updatedCoaches);
    try {
      localStorage.setItem('AQUA_COACHES', JSON.stringify(updatedCoaches));
    } catch (e) {}
    if (targetCoach) {
      syncSaveCoach(targetCoach);
    }

    // 2. Update appUsers if coach has user account and PERSIST TO FIRESTORE
    let matchedUser: AuthUser | null = null;
    const updatedUsers = appUsers.map((u) => {
      if (
        u.coachId === coachId ||
        (targetCoach && (u.barcode === (targetCoach as Coach).barcode || u.name.toLowerCase() === (targetCoach as Coach).name.toLowerCase()))
      ) {
        matchedUser = { ...u, avatarUrl: newAvatarUrl };
        return matchedUser;
      }
      return u;
    });
    setAppUsers(updatedUsers);
    try {
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
    } catch (e) {}
    if (matchedUser) {
      syncSaveUser(matchedUser);
    }

    // 3. If active currentUser is this coach, update currentUser
    if (
      currentUser &&
      (currentUser.coachId === coachId ||
        (targetCoach && currentUser.name.toLowerCase() === (targetCoach as Coach).name.toLowerCase()))
    ) {
      const updatedUser = { ...currentUser, avatarUrl: newAvatarUrl };
      setCurrentUser(updatedUser);
      try {
        localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updatedUser));
      } catch (e) {}
    }
  };

  const handleUpdateCoach = (updatedCoach: Coach) => {
    const updated = coaches.map((c) => (c.id === updatedCoach.id ? updatedCoach : c));
    setCoaches(updated);
    try {
      localStorage.setItem('AQUA_COACHES', JSON.stringify(updated));
    } catch (e) {}
    syncSaveCoach(updatedCoach);

    // Also update appUsers if coach has user account & Cloud Firestore
    let matchedCoachUser: AuthUser | null = null;
    const updatedUsers = appUsers.map((u) => {
      if (
        u.coachId === updatedCoach.id ||
        (u.barcode && u.barcode === updatedCoach.barcode) ||
        u.name.toLowerCase() === updatedCoach.name.toLowerCase()
      ) {
        matchedCoachUser = {
          ...u,
          name: updatedCoach.name,
          avatarUrl: updatedCoach.avatarUrl,
          phone: updatedCoach.phone,
          email: updatedCoach.email || u.email,
          barcode: updatedCoach.barcode || u.barcode,
        };
        return matchedCoachUser;
      }
      return u;
    });
    setAppUsers(updatedUsers);
    try {
      localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
    } catch (e) {}
    if (matchedCoachUser) {
      syncSaveUser(matchedCoachUser);
    }

    // If currentUser is this coach
    if (
      currentUser &&
      (currentUser.coachId === updatedCoach.id ||
        currentUser.name.toLowerCase() === updatedCoach.name.toLowerCase())
    ) {
      const updatedCurr = {
        ...currentUser,
        name: updatedCoach.name,
        avatarUrl: updatedCoach.avatarUrl,
        phone: updatedCoach.phone,
        email: updatedCoach.email || currentUser.email,
        barcode: updatedCoach.barcode || currentUser.barcode,
      };
      setCurrentUser(updatedCurr);
      try {
        localStorage.setItem('AQUA_AUTH_USER', JSON.stringify(updatedCurr));
      } catch (e) {}
    }
  };

  // Delete app user
  const handleDeleteUser = (userId: string) => {
    const updated = appUsers.filter((u) => u.id !== userId);
    setAppUsers(updated);
    localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updated));
    syncDeleteUser(userId);
  };

  // Pricing Package Handlers
  const handleUpdatePricingPackage = (updatedPkg: ClassPricingPackage) => {
    const updated = pricingPackages.map((p) => (p.id === updatedPkg.id ? updatedPkg : p));
    setPricingPackages(updated);
    localStorage.setItem('AQUA_PRICING_PACKAGES', JSON.stringify(updated));
    syncSavePricingPackage(updatedPkg);
  };

  const handleAddPricingPackage = (newPkg: ClassPricingPackage) => {
    const updated = [newPkg, ...pricingPackages];
    setPricingPackages(updated);
    localStorage.setItem('AQUA_PRICING_PACKAGES', JSON.stringify(updated));
    syncSavePricingPackage(newPkg);
  };

  const handleDeletePricingPackage = (pkgId: string) => {
    const updated = pricingPackages.filter((p) => p.id !== pkgId);
    setPricingPackages(updated);
    localStorage.setItem('AQUA_PRICING_PACKAGES', JSON.stringify(updated));
    syncDeletePricingPackage(pkgId);
  };

  // Auto-healing: Jika pendaftar sudah ada di daftar siswa aktif (misal sudah pernah di-ACC sebelumnya),
  // otomatis pastikan status pendaftarannya adalah 'approved' agar tidak terus muncul peringatan 'Menunggu Persetujuan'
  useEffect(() => {
    if (registrations.length === 0 || students.length === 0) return;
    let hasChanges = false;
    const healed = registrations.map((r) => {
      if (r.status === 'pending') {
        const matched = students.find(
          (s) =>
            s.id === r.studentId ||
            s.name.trim().toLowerCase() === r.fullName.trim().toLowerCase() ||
            (r.phone && s.phone && s.phone.replace(/[^0-9]/g, '') === r.phone.replace(/[^0-9]/g, ''))
        );
        if (matched) {
          hasChanges = true;
          const updated = { ...r, status: 'approved' as const, studentId: matched.id };
          syncSaveRegistration(updated);
          return updated;
        }
      }
      return r;
    });
    if (hasChanges) {
      setRegistrations(healed);
      try {
        localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(healed));
      } catch (e) {}
    }
  }, [students, registrations]);

  // Handler to approve online registration and automatically generate a Student record & login account
  const handleApproveAndCreateStudent = (
    reg: StudentRegistration,
    targetClass: UserRole,
    initialQuota: number
  ) => {
    // 1. Cek apakah calon siswa ini sudah pernah didaftarkan / ada di daftar murid aktif
    const existingStudent = students.find(
      (s) =>
        s.id === reg.studentId ||
        s.name.trim().toLowerCase() === reg.fullName.trim().toLowerCase() ||
        (reg.phone && s.phone && s.phone.replace(/[^0-9]/g, '') === reg.phone.replace(/[^0-9]/g, ''))
    );

    if (existingStudent) {
      // Siswa sudah ada, tandai semua pendaftaran terkait sebagai 'approved'
      const updatedRegs = registrations.map((r) =>
        r.id === reg.id ||
        r.fullName.trim().toLowerCase() === reg.fullName.trim().toLowerCase() ||
        (reg.phone && r.phone && r.phone.replace(/[^0-9]/g, '') === reg.phone.replace(/[^0-9]/g, ''))
          ? { ...r, status: 'approved' as const, studentId: existingStudent.id }
          : r
      );
      setRegistrations(updatedRegs);
      try {
        localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(updatedRegs));
      } catch (e) {}

      const targetApprovedReg = updatedRegs.find((r) => r.id === reg.id) || {
        ...reg,
        status: 'approved' as const,
        studentId: existingStudent.id,
      };
      syncSaveRegistration(targetApprovedReg);

      alert(
        `Calon siswa "${reg.fullName}" sudah terdaftar aktif sebagai murid akademi:\n\n` +
        `- NIS / Barcode: ${existingStudent.barcode}\n` +
        `- Kelas: ${existingStudent.roleClass.toUpperCase()}\n` +
        `- Status Kuota: ${existingStudent.remainingQuota}/${existingStudent.totalQuota} Pertemuan\n\n` +
        `Status formulir pendaftaran telah diperbarui menjadi "Disetujui" (ACC).`
      );
      return;
    }

    const codeMap: Record<string, string> = {
      dasar: 'DSR',
      pemula: 'PML',
      prestasi: 'PRS',
      privat_4: 'PV4',
      privat_8: 'PV8',
      privat_12: 'PV12',
    };
    const code = codeMap[targetClass] || 'REN';
    // Cari nomor barcode tertinggi yang sudah ada agar tidak bentrok antar siswa
    const existingNums = students
      .map((s) => {
        const match = s.barcode?.match(new RegExp(`AQUA-${code}-(\\d+)`, 'i'));
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter((n) => !isNaN(n) && n > 0);
    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 101;
    const newBarcode = `AQUA-${code}-${nextNum}`;
    const newStudentId = `std-${code.toLowerCase()}-${Date.now().toString().slice(-4)}`;

    const effectiveQuota =
      targetClass === 'dasar' && (!initialQuota || initialQuota === 12) ? 8 : initialQuota || 8;

    const newStudent: Student = {
      id: newStudentId,
      barcode: newBarcode,
      name: reg.fullName,
      gender: reg.gender,
      age: reg.age,
      birthDate: reg.birthDate,
      roleClass: targetClass,
      phone: reg.phone,
      parentName: reg.parentName,
      emergencyContact: reg.phone,
      joinedDate: new Date().toISOString().split('T')[0],
      status: 'active',
      remainingQuota: effectiveQuota,
      totalQuota: effectiveQuota,
      assignedCoachId: coaches[0]?.id || 'c1',
      avatarUrl:
        reg.gender === 'Perempuan'
          ? 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&auto=format&fit=crop&q=80'
          : 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150&auto=format&fit=crop&q=80',
      notes: reg.notes || `Pendaftaran online resmi: ${reg.id}`,
    };

    const updatedStudents = [newStudent, ...students];
    setStudents(updatedStudents);
    localStorage.setItem('AQUA_STUDENTS', JSON.stringify(updatedStudents));
    syncSaveStudent(newStudent);

    // Create user login credentials
    const baseUsername = (reg.nickname || reg.fullName.split(' ')[0])
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const cleanUsername = `${baseUsername || 'siswa'}${Math.floor(10 + Math.random() * 89)}`;

    const newUser: AuthUser = {
      id: `usr-std-${newStudent.id.replace(/[^a-zA-Z0-9]/g, '')}`,
      name: reg.fullName,
      username: cleanUsername,
      password: 'siswa123',
      email: `${cleanUsername}@aquaflow.id`,
      role: targetClass,
      avatarUrl: newStudent.avatarUrl,
      phone: reg.phone,
      studentId: newStudent.id,
      barcode: newStudent.barcode,
    };

    const updatedUsers = [newUser, ...appUsers];
    setAppUsers(updatedUsers);
    localStorage.setItem('AQUA_APP_USERS', JSON.stringify(updatedUsers));
    syncSaveUser(newUser);

    // Mark all matching registrations as approved
    const updatedRegs = registrations.map((r) =>
      r.id === reg.id || r.fullName.trim().toLowerCase() === reg.fullName.trim().toLowerCase()
        ? { ...r, status: 'approved' as const, studentId: newStudentId }
        : r
    );
    setRegistrations(updatedRegs);
    localStorage.setItem('AQUA_REGISTRATIONS', JSON.stringify(updatedRegs));
    const targetApprovedReg = updatedRegs.find((r) => r.id === reg.id) || {
      ...reg,
      status: 'approved' as const,
      studentId: newStudentId,
    };
    syncSaveRegistration(targetApprovedReg);

    alert(
      `Pendaftaran ${reg.fullName} berhasil disetujui (ACC)!\n\n` +
      `- NIS / Barcode: ${newBarcode}\n` +
      `- Username Login: ${cleanUsername}\n` +
      `- Password Default: siswa123\n` +
      `- Kelas: ${targetClass.toUpperCase()}\n` +
      `- Kuota Sesi: ${initialQuota} Pertemuan\n\n` +
      `Siswa sekarang telah aktif di daftar murid dan dapat login menggunakan username atau scan barcode!`
    );
  };

  // If not logged in, render Public Profile or dedicated Login Page!
  if (!currentUser) {
    if (preLoginView === 'profile') {
      return (
        <PublicProfilePage
          academyProfile={academyProfile}
          pricingPackages={pricingPackages}
          coaches={coaches}
          schedules={schedules}
          onOpenLogin={() => setPreLoginView('login')}
          onRegisterSubmit={handleAddRegistration}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          galleryItems={galleryItems}
        />
      );
    }

    return (
      <LoginPage
        students={students}
        coaches={coaches}
        appUsers={appUsers}
        onLoginSuccess={handleLoginSuccess}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        academyProfile={academyProfile}
        onBackToProfile={() => setPreLoginView('profile')}
        isCloudSynced={isCloudSynced}
        sessionExpiredNotice={sessionExpiredMessage}
      />
    );
  }

  // Render the specific dashboard for the active role
  const renderDashboardContent = () => {
    // If coach clicked Swim Pass from sidebar, show Swim Pass management
    if (activeView === 'barcode' && currentRole === 'pelatih') {
      const displayStudent = currentStudent || students.find((s) => s.id === selectedStudentId) || students[0];
      return (
        <div className="flex flex-col items-center justify-center py-6 px-4 max-w-4xl mx-auto w-full">
          <div className="w-full text-center mb-6">
            <span className="px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-600 dark:text-cyan-400 text-xs font-bold">
              KARTU PRESENSI RESMI
            </span>
            <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
              Kartu Swim Pass Digital & Barcode
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
              Barcode unik untuk setiap siswa guna mempermudah absensi kehadiran di tepi kolam renang.
            </p>
          </div>

          {students.length > 1 && (
            <div className="mb-6 flex flex-wrap items-center justify-center gap-2 max-w-2xl">
              <span className="text-xs font-bold text-slate-400">Pilih Siswa:</span>
              {students.map((st) => (
                <button
                  key={st.id}
                  onClick={() => setSelectedStudentId(st.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    displayStudent?.id === st.id
                      ? 'bg-cyan-600 text-white shadow-md shadow-cyan-600/30'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-cyan-500'
                  }`}
                >
                  {st.name} ({st.barcode})
                </button>
              ))}
            </div>
          )}

          {displayStudent && (
            <div className="max-w-md w-full">
              <BarcodeCard student={displayStudent} standalone={true} academyProfile={academyProfile} />
            </div>
          )}
        </div>
      );
    }

    switch (currentRole) {
      case 'admin':
        return (
          <AdminDashboard
            students={students}
            attendances={attendances}
            schedules={schedules}
            payments={payments}
            revenueTrend={INITIAL_REVENUE_TREND}
            appUsers={appUsers}
            pricingPackages={pricingPackages}
            onUpdatePricingPackage={handleUpdatePricingPackage}
            onAddPricingPackage={handleAddPricingPackage}
            onDeletePricingPackage={handleDeletePricingPackage}
            coaches={coaches}
            onAddCoach={handleAddCoach}
            onDeleteCoach={handleDeleteCoach}
            activeTab={activeView as any}
            onTabChange={(tab) => setActiveView(tab)}
            onOpenScanner={() => setIsScannerOpen(true)}
            onOpenSheets={() => setIsSheetsOpen(true)}
            onViewBarcode={(item) => setBarcodeCardModal(item)}
            onAddStudent={handleAddStudent}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={handleDeleteStudent}
            onAddPayment={handleAddPayment}
            onUpdatePayment={handleUpdatePayment}
            onDeletePayment={handleDeletePayment}
            onUpdatePaymentStatus={handleUpdatePaymentStatus}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onAddAttendance={(rec) => handleAttendanceRecorded(rec)}
            onUpdateAttendance={handleUpdateAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onUpdateTotalAttendance={handleUpdateTotalAttendance}
            onResetStudentAttendance={handleResetStudentAttendance}
            academyProfile={academyProfile}
            onUpdateAcademyProfile={handleUpdateAcademyProfile}
            registrations={registrations}
            onUpdateRegistration={handleUpdateRegistration}
            onDeleteRegistration={handleDeleteRegistration}
            onApproveAndCreateStudent={handleApproveAndCreateStudent}
            onViewPublicLanding={() => {
              handleLogout();
              setPreLoginView('profile');
            }}
            galleryItems={galleryItems}
            onAddGalleryItem={handleAddGalleryItem}
            onDeleteGalleryItem={handleDeleteGalleryItem}
            currentUser={currentUser}
            onUpdateAvatar={handleUpdateAvatar}
            onVerifyPaymentProof={handleVerifyPaymentProof}
            bankAccounts={bankAccounts}
            onAddBankAccount={handleAddBankAccount}
            onUpdateBankAccount={handleUpdateBankAccount}
            onDeleteBankAccount={handleDeleteBankAccount}
            notifications={sessionNotifications}
            onSendNotification={handleSendNotification}
            onDeleteNotification={handleDeleteNotification}
          />
        );

      case 'pelatih':
        return (
          <CoachDashboard
            students={students}
            attendances={attendances}
            payments={payments}
            schedules={schedules}
            coaches={coaches}
            pricingPackages={pricingPackages}
            activeCoachId={currentUser?.coachId || 'c1'}
            activeTab={activeView}
            onTabChange={(tab) => setActiveView(tab)}
            currentUser={currentUser}
            onOpenScanner={() => setIsScannerOpen(true)}
            onViewBarcode={(st) => setBarcodeCardModal(st)}
            onViewCoachBarcode={(cch) => setBarcodeCardModal(cch)}
            onUpdateCoachAvatar={handleUpdateCoachAvatar}
            onUpdateCoach={handleUpdateCoach}
            onAddAttendance={(rec) => handleAttendanceRecorded(rec)}
            onUpdateAttendance={handleUpdateAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onUpdateTotalAttendance={handleUpdateTotalAttendance}
            onResetStudentAttendance={handleResetStudentAttendance}
            notifications={sessionNotifications}
            onSendNotification={handleSendNotification}
            onDeleteNotification={handleDeleteNotification}
            bankAccounts={bankAccounts}
            academyProfile={academyProfile}
            onUpdateAcademyProfile={handleUpdateAcademyProfile}
          />
        );

      // Student roles: Dasar, Pemula, Prestasi, Privat
      case 'dasar':
      case 'pemula':
      case 'prestasi':
      case 'privat_4':
      case 'privat_8':
      case 'privat_12':
      default:
        return (
          <StudentDashboard
            student={currentStudent}
            attendances={attendances.filter((a) => a.studentId === currentStudent?.id)}
            payments={payments.filter((p) => p.studentId === currentStudent?.id)}
            schedules={schedules}
            coaches={coaches}
            pricingPackages={pricingPackages}
            academyProfile={academyProfile}
            bankAccounts={bankAccounts}
            activeTab={activeView === 'barcode' ? 'card' : activeView}
            onTabChange={(tab) => setActiveView(tab)}
            onUpdateStudent={handleUpdateStudent}
            onUpdateAvatar={handleUpdateAvatar}
            onUploadPaymentProof={handleAddPayment}
            notifications={sessionNotifications}
            onMarkNotificationRead={handleMarkNotificationRead}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col antialiased selection:bg-cyan-500 selection:text-white transition-colors duration-200">
      {/* Sidebar Navigation */}
      <Sidebar
        currentRole={currentRole}
        onSelectRole={handleSelectRole}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        isOpenMobile={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={handleToggleSidebar}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenSheets={() => setIsSheetsOpen(true)}
        activeView={activeView}
        setActiveView={setActiveView}
        currentStudent={currentStudent}
        currentUser={currentUser}
        onLogout={handleLogout}
        academyProfile={academyProfile}
        onUpdateAcademyProfile={handleUpdateAcademyProfile}
        finishedStudentsCount={
          students.filter((s) =>
            getStudentCycleSummary(s, payments, attendances, pricingPackages).isActiveCycleDepleted
          ).length
        }
        pendingNotificationsCount={
          currentStudent
            ? sessionNotifications.filter(
                (n) =>
                  (n.studentId === currentStudent.id ||
                    (currentStudent.barcode && n.studentBarcode === currentStudent.barcode) ||
                    n.studentName.trim().toLowerCase() === currentStudent.name.trim().toLowerCase()) &&
                  n.status === 'unread'
              ).length
            : 0
        }
        pendingRegistrationsCount={
          registrations.filter(
            (r) =>
              r.status === 'pending' &&
              !students.some(
                (s) =>
                  s.name.trim().toLowerCase() === r.fullName.trim().toLowerCase() ||
                  (r.phone && s.phone && s.phone.replace(/[^0-9]/g, '') === r.phone.replace(/[^0-9]/g, ''))
              )
          ).length
        }
      />

      {/* Main App Content Area */}
      <div
        className={`${
          isSidebarOpen ? 'lg:pl-72' : 'lg:pl-20'
        } flex flex-col flex-1 min-w-0 transition-all duration-300 ease-in-out`}
      >
        {/* Top Navbar */}
        <Navbar
          currentRole={currentRole}
          onSelectRole={handleSelectRole}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={handleToggleSidebar}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onOpenScanner={() => setIsScannerOpen(true)}
          onOpenSheets={() => setIsSheetsOpen(true)}
          studentsInRole={studentsInCurrentRole}
          currentStudent={currentStudent}
          onSelectStudent={(st) => setSelectedStudentId(st.id)}
          onViewBarcode={(st) => setBarcodeCardModal(st)}
          onViewUserBarcode={(usr) => setBarcodeCardModal(usr)}
          onUpdateAvatar={handleUpdateAvatar}
          currentUser={currentUser}
          onLogout={handleLogout}
          academyProfile={academyProfile}
          sessionRemainingSeconds={sessionRemainingSeconds}
          onExtendSession={handleExtendSession}
        />

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {renderDashboardContent()}
        </main>

        {/* Global Footer Atas Nama Yohes */}
        <AppFooter academyProfile={academyProfile} variant="full" />
      </div>

      {/* Poolside Barcode Scanner Modal (Hanya Admin dan Pelatih untuk Absen) */}
      {(currentRole === 'admin' || currentRole === 'pelatih') && (
        <BarcodeScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          students={students}
          attendances={attendances}
          payments={payments}
          pricingPackages={pricingPackages}
          onAttendanceRecorded={handleAttendanceRecorded}
          activeCoachName={
            (currentUser?.role === 'pelatih' ? currentUser.name : undefined) ||
            coaches[0]?.name ||
            'Pelatih Resmi'
          }
          activeCoachId={
            (currentUser?.role === 'pelatih' ? currentUser.coachId || currentUser.id : undefined) ||
            coaches[0]?.id ||
            'c1'
          }
        />
      )}

      {/* Google Sheets & 00:00 AutoSave Integration Modal */}
      <GoogleSheetsModal
        isOpen={isSheetsOpen}
        onClose={() => setIsSheetsOpen(false)}
        students={students}
        attendances={attendances}
      />

      {/* Floating 00:00 Auto-Save Notification Toast */}
      {autoSaveToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md w-full p-4 rounded-2xl bg-slate-900/95 text-white border border-cyan-500/40 shadow-2xl backdrop-blur-md animate-fadeIn flex items-start gap-3">
          <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400 shrink-0 mt-0.5">
            <Clock className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-cyan-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Simpan Otomatis 00:00 Berhasil</span>
              </span>
              <span className="text-[10px] text-slate-400 font-mono">{autoSaveToast.date}</span>
            </div>
            <p className="text-slate-300 text-[11px] leading-relaxed">{autoSaveToast.text}</p>
          </div>
          <button
            onClick={() => setAutoSaveToast(null)}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Swim / Staff Pass Barcode Modal Preview */}
      {barcodeCardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="relative max-w-md w-full bg-transparent flex flex-col items-center">
            <BarcodeCard
              cardData={barcodeCardModal}
              student={
                barcodeCardModal.roleClass &&
                barcodeCardModal.roleClass !== 'admin' &&
                barcodeCardModal.roleClass !== 'pelatih' &&
                barcodeCardModal.parentName
                  ? barcodeCardModal
                  : undefined
              }
              coach={
                barcodeCardModal.specialty || barcodeCardModal.role === 'pelatih'
                  ? barcodeCardModal
                  : undefined
              }
              user={barcodeCardModal.username ? barcodeCardModal : undefined}
              academyProfile={academyProfile}
              onClose={() => setBarcodeCardModal(null)}
            />
          </div>
        </div>
      )}

      {/* Universal Multi-Device Download & Save Modal */}
      <UniversalDownloadModal />
    </div>
  );
}
