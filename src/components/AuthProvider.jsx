import React, { createContext, useContext, useState, useEffect } from 'react';
import { getCurrentDate } from '../utils/dateUtils.js';
import soundManager from '../utils/soundManager.js';
import { useNotifications } from './NotificationSystem.jsx';
import { encryptData, decryptData, hashPassword } from '../utils/security.js';
import databaseManager from '../utils/database.js';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [token, setToken] = useState(null);
  const { notifyUserLogin, notifyUserLogout, notifyError } = useNotifications();


  // تسجيل العمليات الحساسة
  const logActivity = React.useCallback((action, details = {}) => {
    try {
      const logEntry = {
        timestamp: getCurrentDate(),
        action,
        details,
        user: user?.username || 'unknown'
      };

      // حفظ في localStorage مع تشفير
      const existingLogs = JSON.parse(localStorage.getItem('activity_logs') || '[]');
      existingLogs.push(logEntry);

      // الاحتفاظ بآخر 1000 سجل فقط
      if (existingLogs.length > 1000) {
        existingLogs.splice(0, existingLogs.length - 1000);
      }

      localStorage.setItem('activity_logs', JSON.stringify(existingLogs));
    } catch (error) {
      console.error('خطأ في تسجيل النشاط:', error);
    }
  }, [user]);

  // تسجيل الدخول (يستخدم loginLoading منفصل حتى لا يُعاد تحميل LoginForm ويمسح الأخطاء)
  const login = async (username, password) => {
    try {
      setLoginLoading(true);

      const cleanUsername = String(username || '').trim();
      const usernameLower = cleanUsername.toLowerCase();
      const savedUsers = (() => {
        try {
          const parsed = JSON.parse(localStorage.getItem('users') || '[]');
          return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
          return [];
        }
      })();

      let isValidUser = false;
      let userRole = 'cashier';
      let userEmail = '';
      let foundUserInLocalStorage = null;

      const verifyStoredPassword = (storedPass, rawPass) => {
        if (!storedPass) return false;
        if (storedPass === hashPassword(rawPass)) return true;
        try {
          if (atob(storedPass) === rawPass) return true;
        } catch (_) {}
        return false;
      };

      // 1. البحث في المستخدمين المحفوظين أولاً (بأمان حتى لو كان السجل السحابي يستخدم username بدل name)
      const matchedRecord = savedUsers.find(u => {
        const uName = String(u?.name || u?.username || '').trim().toLowerCase();
        return uName && uName === usernameLower;
      });

      if (matchedRecord) {
        if (matchedRecord.status && matchedRecord.status !== 'active') {
          throw new Error('هذا الحساب معطّل حالياً، يرجى التواصل مع المدير');
        }
        if (verifyStoredPassword(matchedRecord.password, password)) {
          isValidUser = true;
          userRole = matchedRecord.role || 'cashier';
          userEmail = matchedRecord.email || '';
          foundUserInLocalStorage = matchedRecord;
        }
      } else if (usernameLower === 'admin' && password === 'admin') {
        // 2. الدخول الافتراضي للـ admin فقط إذا لم يكن له سجل محفوظ مسبقاً
        isValidUser = true;
        userRole = 'admin';
        userEmail = 'admin@admin.com';
      } else if (savedUsers.length === 0) {
        // 3. حسابات احتياطية فقط عند عدم وجود أي مستخدمين محفوظين
        const fallbackCredentials = {
          'cashier': 'cashier123',
          'manager': 'manager123'
        };
        if (fallbackCredentials[usernameLower] && fallbackCredentials[usernameLower] === password) {
          isValidUser = true;
          userRole = usernameLower === 'manager' ? 'manager' : 'cashier';
          userEmail = `${usernameLower}@admin.com`;
        }
      }

      if (!isValidUser) {
        throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
      }

      // إنشاء بيانات المستخدم
      const displayUsername = foundUserInLocalStorage?.name || foundUserInLocalStorage?.username || cleanUsername;
      const mockUser = {
        id: foundUserInLocalStorage ? foundUserInLocalStorage.id : Date.now(),
        username: displayUsername,
        email: userEmail,
        role: userRole,
        permissions: userRole === 'admin'
          ? ['read', 'write', 'delete', 'admin', 'pos_access', 'manage_products', 'view_reports', 'customer_access', 'manage_shifts']
          : userRole === 'manager'
            ? ['read', 'write', 'delete', 'pos_access', 'manage_products', 'view_reports', 'customer_access', 'manage_shifts']
            : ['pos_access', 'customer_access', 'manage_shifts'],
        lastLogin: getCurrentDate(),
        avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(displayUsername)}&background=random&color=ffffff`
      };

      const mockToken = encryptData(mockUser);

      setUser(mockUser);
      setToken(mockToken);

      // حفظ في localStorage مع تشفير
      localStorage.setItem('auth_token', mockToken);
      localStorage.setItem('user_data', encryptData(mockUser));
      localStorage.removeItem('user_logged_out');

      // تحديث آخر دخول في قاعدة بيانات المستخدمين
      if (foundUserInLocalStorage) {
        const updatedUsers = savedUsers.map(u =>
          String(u.id) === String(foundUserInLocalStorage.id)
            ? { ...u, lastLogin: getCurrentDate() }
            : u
        );
        localStorage.setItem('users', JSON.stringify(updatedUsers));
      }

      // تسجيل عملية تسجيل الدخول + إشعار
      logActivity('LOGIN', { username: displayUsername, success: true });
      try { notifyUserLogin(mockUser.username, mockUser.role); } catch (_) { }

      // تشغيل صوت تسجيل الدخول الناجح
      soundManager.play('login');

      return { success: true, user: mockUser };
    } catch (error) {
      // تسجيل محاولة تسجيل دخول فاشلة + إشعار
      logActivity('LOGIN_FAILED', { username, error: error.message });
      try { notifyError('فشل تسجيل الدخول', error.message); } catch (_) { }

      // تشغيل صوت تسجيل الدخول الفاشل
      soundManager.play('error');

      console.error('خطأ في تسجيل الدخول:', error);
      return { success: false, error: error.message };
    } finally {
      setLoginLoading(false);
    }
  };

  // تسجيل الخروج
  const logout = () => {
    // تشغيل صوت تسجيل الخروج
    soundManager.play('logout');

    // تسجيل عملية تسجيل الخروج + إشعار
    logActivity('LOGOUT', { username: user?.username });
    try { notifyUserLogout(user?.username || ''); } catch (_) { }

    setUser(null);
    setToken(null);
    localStorage.removeItem('auth_token');
    localStorage.removeItem('user_data');
    localStorage.setItem('user_logged_out', 'true');
  };

  // التحقق من الصلاحيات
  const hasPermission = (permission) => {
    if (!user || !Array.isArray(user.permissions)) return false;
    return user.permissions.includes(permission);
  };

  // التحقق من الدور
  const hasRole = (role) => {
    if (!user) return false;
    return user.role === role;
  };

  // تحديث بيانات المستخدم
  const updateUser = (updates) => {
    const updatedUser = { ...user, ...updates };
    setUser(updatedUser);
    localStorage.setItem('user_data', encryptData(updatedUser));
    logActivity('PROFILE_UPDATE', { updates });
  };

  // تغيير كلمة المرور فعلياً في قاعدة المستخدمين المحلية و IndexedDB
  const changePassword = async (oldPassword, newPassword) => {
    try {
      if (!user) {
        throw new Error('يرجى تسجيل الدخول أولاً');
      }
      if (!newPassword || newPassword.length < 6) {
        throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      }

      const savedUsers = (() => {
        try {
          const parsed = JSON.parse(localStorage.getItem('users') || '[]');
          return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
          return [];
        }
      })();

      const currentUsernameLower = String(user.username || '').trim().toLowerCase();
      const idx = savedUsers.findIndex(u =>
        String(u?.id) === String(user.id) ||
        String(u?.name || u?.username || '').trim().toLowerCase() === currentUsernameLower
      );

      let oldMatches = false;
      if (idx !== -1) {
        const storedPass = savedUsers[idx].password;
        if (storedPass === hashPassword(oldPassword)) {
          oldMatches = true;
        } else {
          try {
            if (atob(storedPass || '') === oldPassword) oldMatches = true;
          } catch (_) {}
        }
      } else if (currentUsernameLower === 'admin' && oldPassword === 'admin') {
        oldMatches = true;
      }

      if (!oldMatches) {
        throw new Error('كلمة المرور القديمة غير صحيحة');
      }

      const newHashedPassword = hashPassword(newPassword);
      const nowIso = new Date().toISOString();
      let updatedUserRecord;
      let updatedUsers;

      if (idx !== -1) {
        updatedUserRecord = { ...savedUsers[idx], password: newHashedPassword, updated_at: nowIso };
        updatedUsers = savedUsers.map((u, i) => (i === idx ? updatedUserRecord : u));
      } else {
        updatedUserRecord = {
          id: user.id || 1,
          name: user.username,
          email: user.email || `${user.username}@admin.com`,
          phone: '',
          role: user.role || 'admin',
          status: 'active',
          password: newHashedPassword,
          createdAt: getCurrentDate(),
          lastLogin: getCurrentDate(),
          updated_at: nowIso
        };
        updatedUsers = [updatedUserRecord, ...savedUsers];
      }

      localStorage.setItem('users', JSON.stringify(updatedUsers));
      databaseManager.update('users', updatedUserRecord).catch(() => {});

      logActivity('PASSWORD_CHANGE', { success: true, username: user.username });
      return { success: true };
    } catch (error) {
      logActivity('PASSWORD_CHANGE_FAILED', { error: error.message });
      return { success: false, error: error.message };
    }
  };

  // تحميل بيانات المستخدم من localStorage
  useEffect(() => {
    const loadUserData = () => {
      try {
        const savedToken = localStorage.getItem('auth_token');
        const savedUserData = localStorage.getItem('user_data');
        const explicitLogout = localStorage.getItem('user_logged_out') === 'true';

        if (savedToken && savedUserData) {
          const decryptedUser = decryptData(savedUserData);
          if (decryptedUser && decryptedUser.username) {
            setUser(decryptedUser);
            setToken(savedToken);
          } else {
            // مسح البيانات التالفة
            localStorage.removeItem('auth_token');
            localStorage.removeItem('user_data');
          }
        } else if (!explicitLogout) {
          // التغيير التلقائي لتطبيق POS المكتبي: الدخول التلقائي بحساب المدير عند التشغيل لأول مرة
          const defaultAdmin = {
            id: 'admin',
            username: 'admin',
            email: 'admin@admin.com',
            role: 'admin',
            permissions: ['read', 'write', 'delete', 'admin', 'pos_access', 'manage_products', 'view_reports', 'customer_access', 'manage_shifts'],
            lastLogin: getCurrentDate(),
            avatar: 'https://ui-avatars.com/api/?name=admin&background=random&color=ffffff'
          };
          const mockToken = encryptData(defaultAdmin);
          setUser(defaultAdmin);
          setToken(mockToken);
          localStorage.setItem('auth_token', mockToken);
          localStorage.setItem('user_data', encryptData(defaultAdmin));
        }
      } catch (error) {
        console.error('خطأ في تحميل بيانات المستخدم:', error);
        localStorage.removeItem('auth_token');
        localStorage.removeItem('user_data');
      } finally {
        setLoading(false);
      }
    };

    const timeoutId = setTimeout(loadUserData, 100);
    return () => clearTimeout(timeoutId);
  }, []);

  const value = {
    user,
    token,
    loading,
    loginLoading,
    login,
    logout,
    hasPermission,
    hasRole,
    updateUser,
    changePassword,
    logActivity,
    encryptData,
    decryptData
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
