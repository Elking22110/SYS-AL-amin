import React, { useState } from 'react';
import { useAuth } from './AuthProvider';
import { formatDateTime, getCurrentDate } from '../utils/dateUtils.js';
import { 
  User, 
  Mail, 
  Shield, 
  Key, 
  LogOut, 
  Save, 
  Eye, 
  EyeOff,
  CheckCircle,
  AlertCircle,
  Loader2,
  Settings,
  Activity,
  Clock
} from 'lucide-react';

const UserProfile = () => {
  const { user, logout, updateUser, changePassword, logActivity } = useAuth();
  const [activeTab, setActiveTab] = useState('profile');
  const [passwordForm, setPasswordForm] = useState({
    oldPassword: '',
    newPassword: '',
    confirmPassword: ''
  });
  const [showPasswords, setShowPasswords] = useState({
    old: false,
    new: false,
    confirm: false
  });
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage({ type: '', text: '' });

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setMessage({ type: 'error', text: 'كلمات المرور الجديدة غير متطابقة' });
      setLoading(false);
      return;
    }

    if (passwordForm.newPassword.length < 6) {
      setMessage({ type: 'error', text: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
      setLoading(false);
      return;
    }

    const result = await changePassword(passwordForm.oldPassword, passwordForm.newPassword);
    
    if (result.success) {
      setMessage({ type: 'success', text: 'تم تغيير كلمة المرور بنجاح' });
      setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
    } else {
      setMessage({ type: 'error', text: result.error || 'فشل في تغيير كلمة المرور' });
    }
    
    setLoading(false);
  };

  const handleLogout = () => {
    logActivity('LOGOUT_CONFIRMED', { username: user.username });
    logout();
  };

  const getRoleColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-purple-100 text-purple-800 border-purple-300';
      case 'manager': return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'cashier': return 'bg-green-100 text-green-800 border-green-300';
      default: return 'bg-slate-100 text-slate-700 border-slate-300';
    }
  };

  const getRoleName = (role) => {
    switch (role) {
      case 'admin': return 'مدير عام';
      case 'manager': return 'مدير';
      case 'cashier': return 'كاشير';
      default: return 'مستخدم';
    }
  };

  const getPermissionColor = (permission) => {
    switch (permission) {
      case 'admin': return 'bg-red-100 text-red-800 border border-red-200';
      case 'write': return 'bg-blue-100 text-blue-800 border border-blue-200';
      case 'read': return 'bg-green-100 text-green-800 border border-green-200';
      case 'delete': return 'bg-orange-100 text-orange-800 border border-orange-200';
      default: return 'bg-slate-100 text-slate-700 border border-slate-200';
    }
  };

  const activityLogs = React.useMemo(() => {
    try {
      const logs = JSON.parse(localStorage.getItem('activity_logs') || '[]');
      if (!Array.isArray(logs)) return [];
      const filtered = user?.role === 'admin'
        ? logs
        : logs.filter(l => String(l?.user || '').toLowerCase() === String(user?.username || '').toLowerCase());
      return filtered.slice(-30).reverse();
    } catch (_) {
      return [];
    }
  }, [activeTab, user]);

  return (
    <div className="glass-card hover-lift animate-fadeInUp p-6">
      <div className="flex items-center mb-6">
        <div className="w-16 h-16 bg-gradient-to-r from-purple-500 to-blue-500 rounded-full flex items-center justify-center ml-4">
          <User className="h-8 w-8 text-white" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">{user?.username}</h2>
          <p className="text-slate-600 text-sm">{user?.email}</p>
          <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full border mt-1 ${getRoleColor(user?.role)}`}>
            {getRoleName(user?.role)}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-6 flex-wrap">
        <button
          onClick={() => setActiveTab('profile')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            activeTab === 'profile' 
              ? 'bg-purple-600 text-white shadow-sm' 
              : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
          }`}
        >
          <User className="h-4 w-4 inline ml-2" />
          الملف الشخصي
        </button>
        <button
          onClick={() => setActiveTab('security')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            activeTab === 'security' 
              ? 'bg-purple-600 text-white shadow-sm' 
              : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
          }`}
        >
          <Shield className="h-4 w-4 inline ml-2" />
          الأمان
        </button>
        <button
          onClick={() => setActiveTab('activity')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors ${
            activeTab === 'activity' 
              ? 'bg-purple-600 text-white shadow-sm' 
              : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
          }`}
        >
          <Activity className="h-4 w-4 inline ml-2" />
          النشاط
        </button>
      </div>

      {/* Profile Tab */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">اسم المستخدم</label>
              <div className="input-modern flex items-center gap-3">
                <User className="h-5 w-5 text-purple-600 shrink-0" />
                <span className="text-slate-800">{user?.username}</span>
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-2">البريد الإلكتروني</label>
              <div className="input-modern flex items-center gap-3">
                <Mail className="h-5 w-5 text-purple-600 shrink-0" />
                <span className="text-slate-800">{user?.email || 'غير محدد'}</span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">الدور</label>
            <div className="input-modern flex items-center gap-3">
              <Shield className="h-5 w-5 text-purple-600 shrink-0" />
              <span className="text-slate-800">
                {getRoleName(user?.role)}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">الصلاحيات</label>
            <div className="flex flex-wrap gap-2">
              {(user?.permissions || []).map((permission) => (
                <span
                  key={permission}
                  className={`px-3 py-1 text-xs font-semibold rounded-full ${getPermissionColor(permission)}`}
                >
                  {permission === 'admin' ? 'إدارة' : 
                   permission === 'write' ? 'كتابة' : 
                   permission === 'read' ? 'قراءة' : 
                   permission === 'delete' ? 'حذف' :
                   permission === 'pos_access' ? 'نقطة البيع' :
                   permission === 'manage_products' ? 'إدارة المنتجات' :
                   permission === 'view_reports' ? 'عرض التقارير' :
                   permission === 'customer_access' ? 'العملاء والموردين' :
                   permission === 'manage_shifts' ? 'إدارة الورديات' : permission}
                </span>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">آخر تسجيل دخول</label>
            <div className="input-modern flex items-center gap-3">
              <Clock className="h-5 w-5 text-purple-600 shrink-0" />
              <span className="text-slate-800">{formatDateTime(user?.lastLogin)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Security Tab */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div className="relative">
              <Key className="absolute right-4 top-1/2 transform -translate-y-1/2 text-purple-300 h-5 w-5" />
              <input
                type={showPasswords.old ? 'text' : 'password'}
                value={passwordForm.oldPassword}
                onChange={(e) => setPasswordForm({...passwordForm, oldPassword: e.target.value})}
                className="input-modern w-full pr-12 pl-12 py-3 text-right font-medium"
                placeholder="كلمة المرور الحالية"
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => setShowPasswords({...showPasswords, old: !showPasswords.old})}
                className="absolute left-4 top-1/2 transform -translate-y-1/2 text-purple-300 hover:text-slate-800 transition-colors"
              >
                {showPasswords.old ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>

            <div className="relative">
              <Key className="absolute right-4 top-1/2 transform -translate-y-1/2 text-purple-300 h-5 w-5" />
              <input
                type={showPasswords.new ? 'text' : 'password'}
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm({...passwordForm, newPassword: e.target.value})}
                className="input-modern w-full pr-12 pl-12 py-3 text-right font-medium"
                placeholder="كلمة المرور الجديدة"
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => setShowPasswords({...showPasswords, new: !showPasswords.new})}
                className="absolute left-4 top-1/2 transform -translate-y-1/2 text-purple-300 hover:text-slate-800 transition-colors"
              >
                {showPasswords.new ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>

            <div className="relative">
              <Key className="absolute right-4 top-1/2 transform -translate-y-1/2 text-purple-300 h-5 w-5" />
              <input
                type={showPasswords.confirm ? 'text' : 'password'}
                value={passwordForm.confirmPassword}
                onChange={(e) => setPasswordForm({...passwordForm, confirmPassword: e.target.value})}
                className="input-modern w-full pr-12 pl-12 py-3 text-right font-medium"
                placeholder="تأكيد كلمة المرور الجديدة"
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => setShowPasswords({...showPasswords, confirm: !showPasswords.confirm})}
                className="absolute left-4 top-1/2 transform -translate-y-1/2 text-purple-300 hover:text-slate-800 transition-colors"
              >
                {showPasswords.confirm ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>

            {message.text && (
              <div className={`p-4 rounded-lg ${
                message.type === 'success' 
                  ? 'bg-green-50 border border-green-300' 
                  : 'bg-red-50 border border-red-300'
              }`}>
                <div className="flex items-center gap-2">
                  {message.type === 'success' ? (
                    <CheckCircle className="h-5 w-5 text-green-700 shrink-0" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-red-700 shrink-0" />
                  )}
                  <span className={`text-sm font-semibold ${
                    message.type === 'success' ? 'text-green-800' : 'text-red-800'
                  }`}>
                    {message.text}
                  </span>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-3 font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                  جاري التحديث...
                </>
              ) : (
                <>
                  <Save className="h-5 w-5 mr-2" />
                  تغيير كلمة المرور
                </>
              )}
            </button>
          </form>
        </div>
      )}

      {/* Activity Tab */}
      {activeTab === 'activity' && (
        <div className="space-y-3">
          {activityLogs.length === 0 ? (
            <div className="text-center text-slate-500 py-8">
              <Activity className="h-12 w-12 mx-auto mb-2 opacity-50" />
              <p className="font-semibold text-slate-700">لا توجد أنشطة مسجلة حتى الآن</p>
              <p className="text-xs text-slate-500 mt-1">جميع عمليات الدخول وتغيير كلمة المرور يتم تسجيلها تلقائياً</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {activityLogs.map((log, i) => (
                <div key={`${log.timestamp}-${i}`} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-purple-600 shrink-0" />
                    <span className="font-bold text-slate-800">{log.action}</span>
                    <span className="text-xs text-slate-500">({log.user})</span>
                  </div>
                  <span className="text-xs text-slate-500">{formatDateTime(log.timestamp)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Logout Button */}
      <div className="mt-8 pt-6 border-t border-slate-200">
        <button
          onClick={handleLogout}
          className="w-full bg-red-50 text-red-700 font-semibold py-3 rounded-lg hover:bg-red-100 transition-all duration-300 flex items-center justify-center gap-2 border border-red-200"
        >
          <LogOut className="h-5 w-5" />
          تسجيل الخروج
        </button>
      </div>
    </div>
  );
};

export default UserProfile;
