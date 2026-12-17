import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, KeyRound, Pencil, ShieldAlert, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../api/client';
import type { AuthUser, Device, ManagedUser, UserRole } from '../types/tracker';
import { pickNextFreeColor } from '../utils/avatars';
import { formatDateTime } from '../utils/format';
import { getTranslations, type AppLang } from '../utils/i18n';
import { ColorDot } from './ColorDot';
import { ColorPicker } from './ColorPicker';

interface UsersViewProps {
  currentUser: AuthUser;
  devices: Device[];
  lang: AppLang;
  onSelfProfileChange?: (updated: ManagedUser) => void;
}

export function UsersView({ currentUser, devices, lang, onSelfProfileChange }: UsersViewProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create user form
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [newColor, setNewColor] = useState('#2563eb');
  const [newDeviceIds, setNewDeviceIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // Per-user device checkbox drafts, profile color editor & password reset
  const [draftAssignments, setDraftAssignments] = useState<Record<string, string[]>>({});
  const [savingAssignId, setSavingAssignId] = useState<string | null>(null);
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [editProfileId, setEditProfileId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editColor, setEditColor] = useState('#059669');
  const [savingProfileId, setSavingProfileId] = useState<string | null>(null);

  const t = getTranslations(lang);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getUsers();
      setUsers(res.users);
      const drafts: Record<string, string[]> = {};
      for (const u of res.users) {
        drafts[u.id] = u.device_ids;
      }
      setDraftAssignments(drafts);
      setNewColor(pickNextFreeColor(res.users.map((u) => u.color)));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    } finally {
      setLoading(false);
    }
  }, [t.users.loadError]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const toggleNewDevice = (deviceId: string) => {
    setNewDeviceIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId],
    );
  };

  const toggleUserDevice = (userId: string, deviceId: string) => {
    setDraftAssignments((prev) => {
      const curr = prev[userId] || [];
      const next = curr.includes(deviceId) ? curr.filter((id) => id !== deviceId) : [...curr, deviceId];
      return { ...prev, [userId]: next };
    });
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setCreating(true);
    try {
      await api.createUser({
        username: username.trim(),
        display_name: displayName.trim() || username.trim(),
        password,
        role,
        device_ids: role === 'admin' ? [] : newDeviceIds,
        color: newColor,
      });
      setUsername('');
      setDisplayName('');
      setPassword('');
      setRole('user');
      setNewDeviceIds([]);
      setNotice(t.users.noticeCreated);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    } finally {
      setCreating(false);
    }
  };

  const startEditProfile = (u: ManagedUser) => {
    if (editProfileId === u.id) {
      setEditProfileId(null);
      return;
    }
    setEditProfileId(u.id);
    setEditDisplayName(u.display_name);
    setEditColor(u.color || pickNextFreeColor(users.map((x) => x.color)));
    setResetUserId(null);
    setError('');
  };

  const handleSaveProfile = async (userId: string) => {
    setSavingProfileId(userId);
    setError('');
    setNotice('');
    try {
      const res = await api.updateUser(userId, {
        display_name: editDisplayName.trim(),
        color: editColor,
      });
      setEditProfileId(null);
      setNotice(t.users.noticeProfileUpdated);
      if (userId === currentUser.id) {
        onSelfProfileChange?.(res.user);
      }
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    } finally {
      setSavingProfileId(null);
    }
  };

  const handleSaveDevices = async (userId: string) => {
    setSavingAssignId(userId);
    setError('');
    setNotice('');
    try {
      const selected = draftAssignments[userId] || [];
      await api.assignUserDevices(userId, selected);
      setNotice(t.users.noticeAccessUpdated);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    } finally {
      setSavingAssignId(null);
    }
  };

  const handleToggleActive = async (u: ManagedUser) => {
    setError('');
    try {
      await api.updateUser(u.id, { is_active: !u.is_active });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    }
  };

  const handleSavePassword = async (userId: string) => {
    setError('');
    setNotice('');
    try {
      await api.updateUser(userId, { password: resetPasswordVal });
      setResetUserId(null);
      setResetPasswordVal('');
      setNotice(t.users.noticePasswordUpdated);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    setError('');
    try {
      await api.deleteUser(u.id);
      setNotice(t.users.noticeDeleted(u.username));
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.users.loadError);
    }
  };

  const takenColorsAll = users.map((u) => ({ color: u.color, ownerLabel: u.display_name }));

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{t.users.title}</h1>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Create User Form */}
          <form
            onSubmit={handleCreateUser}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <UserPlus className="w-4 h-4 text-emerald-600" />
              <span>{t.users.createTitle}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.users.usernameLatin}
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="operator_01"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.users.nameLabel}
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t.users.namePlaceholder}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.users.passwordMin}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.users.roleLabel}
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="user">{t.users.roleUserOpt}</option>
                  <option value="admin">{t.users.roleAdminOpt}</option>
                </select>
              </div>
            </div>

            <div className="pt-1">
              <ColorPicker
                color={newColor}
                takenColors={takenColorsAll}
                onChangeColor={setNewColor}
                label={t.users.userColor}
                lang={lang}
              />
            </div>

            {role === 'user' && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  {t.users.assignedDevices}
                </div>
                {devices.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.users.noDevicesYet}</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                    {devices.map((dev) => (
                      <label
                        key={dev.id}
                        className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={newDeviceIds.includes(dev.id)}
                          onChange={() => toggleNewDevice(dev.id)}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                        />
                        <ColorDot color={dev.color} size="sm" />
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {dev.name}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 px-4 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {creating ? t.users.creating : t.users.createBtn}
            </button>
          </form>

          {/* Users List & Checkbox Assignment */}
          <div className="lg:col-span-7 space-y-4">
            {loading ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-500">
                {t.users.loadingList}
              </div>
            ) : users.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {t.users.emptyList}
                </div>
              </div>
            ) : (
              users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const draft = draftAssignments[u.id] || [];
                const changed =
                  draft.length !== u.device_ids.length ||
                  draft.some((id) => !u.device_ids.includes(id));
                const takenByOtherUsers = users
                  .filter((other) => other.id !== u.id && other.color)
                  .map((other) => ({ color: other.color, ownerLabel: other.display_name }));

                return (
                  <div
                    key={u.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ColorDot color={u.color} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 flex-wrap">
                            <span>{u.display_name}</span>
                            <span className="text-xs font-mono font-normal text-slate-500">@{u.username}</span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {u.role === 'admin' ? t.users.adminSeesAll : t.roleUser} ·{' '}
                            {u.is_active ? t.users.active : t.users.blocked} · {t.users.lastLogin}:{' '}
                            {formatDateTime(u.last_login_at, lang)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => startEditProfile(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                          title={t.users.profileBtn}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{t.users.profileBtn}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setResetUserId(resetUserId === u.id ? null : u.id);
                            setResetPasswordVal('');
                            setEditProfileId(null);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                          title={t.users.passwordBtn}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{t.users.passwordBtn}</span>
                        </button>

                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>{u.is_active ? t.users.blockBtn : t.users.unblockBtn}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={t.users.deleteUserTip}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {editProfileId === u.id && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            {t.users.displayName}
                          </label>
                          <input
                            type="text"
                            value={editDisplayName}
                            onChange={(e) => setEditDisplayName(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                          />
                        </div>
                        <ColorPicker
                          color={editColor}
                          takenColors={takenByOtherUsers}
                          onChangeColor={setEditColor}
                          label={t.users.userColor}
                          lang={lang}
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditProfileId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {t.users.cancelBtn}
                          </button>
                          <button
                            type="button"
                            disabled={savingProfileId === u.id}
                            onClick={() => handleSaveProfile(u.id)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {savingProfileId === u.id ? t.users.saving : t.users.saveBtn}
                          </button>
                        </div>
                      </div>
                    )}

                    {resetUserId === u.id && (
                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <input
                          type="password"
                          minLength={8}
                          value={resetPasswordVal}
                          onChange={(e) => setResetPasswordVal(e.target.value)}
                          placeholder={t.users.newPasswordPlaceholder}
                          className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePassword(u.id)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {t.users.savePasswordBtn}
                        </button>
                      </div>
                    )}

                    {u.role === 'user' && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            {t.users.visibleDevicesFor(u.username, draft.length, devices.length)}
                          </span>
                          <button
                            type="button"
                            disabled={!changed || savingAssignId === u.id}
                            onClick={() => handleSaveDevices(u.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{savingAssignId === u.id ? t.users.saving : t.users.saveAccess}</span>
                          </button>
                        </div>

                        {devices.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t.users.connectDeviceFirst}
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {devices.map((dev) => (
                              <label
                                key={dev.id}
                                className="flex items-center gap-2.5 p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer text-xs hover:border-emerald-500/60"
                              >
                                <input
                                  type="checkbox"
                                  checked={draft.includes(dev.id)}
                                  onChange={() => toggleUserDevice(u.id, dev.id)}
                                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                />
                                <ColorDot color={dev.color} size="xs" />
                                <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                  {dev.name}
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
