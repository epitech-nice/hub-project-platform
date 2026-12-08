import axios from 'axios';
import { renderHook, waitFor, act } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';

jest.mock('axios');

const mockPush = jest.fn();
let mockPathname = '/';
jest.mock('next/router', () => ({
  useRouter: () => mockRouter,
}));
// L'objet routeur doit garder la même identité d'un rendu à l'autre (l'effet du callback dépend de lui)
const mockRouter = {
  get pathname() {
    return mockPathname;
  },
  push: (...args) => mockPush(...args),
};

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const makeToken = (payload) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`;

const STUDENT = { id: 'u1', name: 'Alice', email: 'alice@epitech.eu', role: 'student' };
const ADMIN = { id: 'u2', name: 'Bob', email: 'bob@epitech.eu', role: 'admin' };
const API_USER = { _id: 'u1', name: 'Alice Martin', email: 'alice@epitech.eu', role: 'student' };

const wrapper = ({ children }) => <AuthProvider>{children}</AuthProvider>;
const mount = () => renderHook(() => useAuth(), { wrapper });

beforeEach(() => {
  localStorage.clear();
  mockPush.mockClear();
  mockPathname = '/';
  window.location.hash = '';
  process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test';
  axios.get.mockReset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('AuthProvider : au chargement', () => {
  it('is unauthenticated once loaded when there is no stored token, and calls no API', async () => {
    const { result } = mount();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current).toMatchObject({ user: null, token: null, isAuthenticated: false, isAdmin: false });
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('reads the stored token, then replaces the provisional user by the one from the API', async () => {
    const token = makeToken(STUDENT);
    localStorage.setItem('token', token);
    axios.get.mockResolvedValue({ data: { data: API_USER } });

    const { result } = mount();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(axios.get).toHaveBeenCalledWith('https://api.example.test/api/users/me', { headers: { Authorization: `Bearer ${token}` } });
    expect(result.current.user).toEqual(API_USER);
    expect(result.current).toMatchObject({ token, isAuthenticated: true, isAdmin: false });
  });

  it('shows the provisional user decoded from the token while the API call is pending', async () => {
    localStorage.setItem('token', makeToken(ADMIN));
    let resolve;
    axios.get.mockReturnValue(new Promise((r) => (resolve = r)));

    const { result } = mount();
    await waitFor(() => expect(result.current.user).toMatchObject({ _id: 'u2', name: 'Bob', role: 'admin' }));

    expect(result.current.loading).toBe(true);
    expect(result.current.isAdmin).toBe(true);
    await act(async () => resolve({ data: { data: { ...ADMIN, _id: 'u2' } } }));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('defaults the role of a token without role to student', async () => {
    localStorage.setItem('token', makeToken({ id: 'u3', name: 'Sans rôle' }));
    axios.get.mockReturnValue(new Promise(() => {}));

    const { result } = mount();

    await waitFor(() => expect(result.current.user).toMatchObject({ _id: 'u3', role: 'student' }));
    expect(result.current.isAdmin).toBe(false);
  });

  it('signs out and forgets the token when the server rejects it (401 or 403)', async () => {
    for (const status of [401, 403]) {
      localStorage.setItem('token', makeToken(STUDENT));
      axios.get.mockRejectedValue({ response: { status } });

      const { result, unmount } = mount();
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current).toMatchObject({ user: null, token: null, isAuthenticated: false });
      expect(localStorage.getItem('token')).toBeNull();
      unmount();
    }
  });

  // Régression de l'incident du 2026-09-14 : un 429 au chargement déconnectait des étudiants valides
  it.each([[429], [500], [502], [503]])('keeps the session when the API answers %s', async (status) => {
    const token = makeToken(STUDENT);
    localStorage.setItem('token', token);
    axios.get.mockRejectedValue({ response: { status } });

    const { result } = mount();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(localStorage.getItem('token')).toBe(token);
    expect(result.current).toMatchObject({ token, isAuthenticated: true });
    expect(result.current.user).toMatchObject({ _id: 'u1', name: 'Alice' });
  });

  it('keeps the session on a network failure with no response', async () => {
    const token = makeToken(STUDENT);
    localStorage.setItem('token', token);
    axios.get.mockRejectedValue(new Error('Network Error'));

    const { result } = mount();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(localStorage.getItem('token')).toBe(token);
    expect(result.current.isAuthenticated).toBe(true);
  });

  it('keeps a token it cannot decode and relies on the API for the user', async () => {
    localStorage.setItem('token', 'pas-un-jwt');
    axios.get.mockResolvedValue({ data: { data: API_USER } });

    const { result } = mount();
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.user).toEqual(API_USER);
    expect(result.current.token).toBe('pas-un-jwt');
  });
});

describe('AuthProvider : déconnexion', () => {
  it('forgets the token and the user and goes back to the home page', async () => {
    localStorage.setItem('token', makeToken(STUDENT));
    axios.get.mockResolvedValue({ data: { data: API_USER } });
    const { result } = mount();
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    act(() => result.current.logout());

    expect(localStorage.getItem('token')).toBeNull();
    expect(result.current).toMatchObject({ user: null, token: null, isAuthenticated: false });
    expect(mockPush).toHaveBeenCalledWith('/');
  });
});

describe('AuthProvider : retour de connexion Microsoft (/auth/callback)', () => {
  const arrive = async ({ token, redirectTo, pathname = '/auth/callback' }) => {
    mockPathname = pathname;
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (redirectTo !== undefined) params.set('redirectTo', redirectTo);
    window.location.hash = params.toString();
    axios.get.mockResolvedValue({ data: { data: API_USER } });
    const view = mount();
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    return view;
  };

  it('stores the token, signs the user in, removes the fragment from the URL and loads the full profile', async () => {
    const token = makeToken(STUDENT);

    const { result } = await arrive({ token, redirectTo: '/dashboard' });

    expect(localStorage.getItem('token')).toBe(token);
    expect(window.location.hash).toBe('');
    await waitFor(() => expect(result.current.user).toEqual(API_USER));
    expect(result.current.isAuthenticated).toBe(true);
  });

  it('sends a student to /dashboard and an admin to /admin/dashboard by default', async () => {
    await arrive({ token: makeToken(STUDENT) });
    expect(mockPush).toHaveBeenLastCalledWith('/dashboard');

    mockPush.mockClear();
    localStorage.clear();
    await arrive({ token: makeToken(ADMIN) });
    expect(mockPush).toHaveBeenLastCalledWith('/admin/dashboard');
  });

  it('follows the redirectTo of the fragment when it is an internal path', async () => {
    await arrive({ token: makeToken(STUDENT), redirectTo: '/projects/edit/42?tab=1' });

    expect(mockPush).toHaveBeenCalledWith('/projects/edit/42?tab=1');
  });

  it.each([['//evil.example.test'], ['https://evil.example.test'], ['dashboard']])('ignores the unsafe redirectTo %p', async (redirectTo) => {
    await arrive({ token: makeToken(STUDENT), redirectTo });

    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });

  it.each([
    ['an encoded double slash', '/%2Fevil.example.test'],
    ['an encoded backslash', '/%5Cevil.example.test'],
  ])('never turns %s into a protocol-relative URL', async (_label, redirectTo) => {
    await arrive({ token: makeToken(STUDENT), redirectTo });

    const target = mockPush.mock.calls[0][0];
    expect(target.startsWith('//')).toBe(false);
    expect(target.startsWith('/\\')).toBe(false);
  });

  it('gives priority to the page stored before the login (QR scan), then forgets it', async () => {
    localStorage.setItem('postLoginRedirect', '/inventory/scan/abc');

    await arrive({ token: makeToken(STUDENT), redirectTo: '/dashboard' });

    expect(mockPush).toHaveBeenCalledWith('/inventory/scan/abc');
    expect(localStorage.getItem('postLoginRedirect')).toBeNull();
  });

  it('refuses an unsafe stored redirect but still forgets it', async () => {
    localStorage.setItem('postLoginRedirect', '//evil.example.test');

    await arrive({ token: makeToken(STUDENT), redirectTo: '/dashboard' });

    expect(mockPush).toHaveBeenCalledWith('/dashboard');
    expect(localStorage.getItem('postLoginRedirect')).toBeNull();
  });

  it('treats a token without role as a student while the profile loads', async () => {
    mockPathname = '/auth/callback';
    window.location.hash = `token=${makeToken({ id: 'u9' })}`;
    axios.get.mockReturnValue(new Promise(() => {}));

    const { result } = mount();

    await waitFor(() => expect(result.current.user).toEqual({ _id: 'u9', role: 'student' }));
    expect(result.current.isAdmin).toBe(false);
  });

  it('does nothing outside /auth/callback, even with a token in the fragment', async () => {
    const { result } = await arrive({ token: makeToken(STUDENT), pathname: '/dashboard' });

    expect(localStorage.getItem('token')).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does nothing when the fragment holds no token', async () => {
    await arrive({ redirectTo: '/dashboard' });

    expect(localStorage.getItem('token')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('does not sign in with a token that cannot be decoded, and does not redirect', async () => {
    const { result } = await arrive({ token: 'pas-un-jwt', redirectTo: '/dashboard' });

    expect(result.current.isAuthenticated).toBe(false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('keeps the signed-in session when the profile call fails (the token is valid)', async () => {
    mockPathname = '/auth/callback';
    window.location.hash = `token=${makeToken(STUDENT)}`;
    axios.get.mockRejectedValue({ response: { status: 429 } });

    const { result } = mount();
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.user).toMatchObject({ _id: 'u1', role: 'student' });
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });
});
