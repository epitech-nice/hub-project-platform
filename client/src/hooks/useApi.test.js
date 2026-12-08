import axios from 'axios';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useApi } from './useApi';

let mockToken = null;
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({ token: mockToken }),
}));

// Vrai axios, vrais intercepteurs : seul le transport est remplacé par un adaptateur
let calls;
let respond;
const savedAdapter = axios.defaults.adapter;

const ok = (config, data = {}) => ({ data, status: 200, statusText: 'OK', headers: {}, config });
const fail = (config, status, data) => {
  const err = new axios.AxiosError('Request failed', 'ERR_BAD_REQUEST', config, null, { data, status, statusText: '', headers: {}, config });
  return Promise.reject(err);
};

beforeEach(() => {
  mockToken = null;
  calls = [];
  respond = (config) => Promise.resolve(ok(config, { received: true }));
  axios.defaults.adapter = (config) => {
    calls.push(config);
    return respond(config);
  };
  process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  axios.defaults.adapter = savedAdapter;
  jest.restoreAllMocks();
});

describe('useApi : requêtes', () => {
  it('sends the bearer token and the base URL, and resolves with the response body', async () => {
    mockToken = 'tok-123';
    const { result } = renderHook(() => useApi());

    let data;
    await act(async () => {
      data = await result.current.get('/api/projects');
    });

    expect(data).toEqual({ received: true });
    expect(calls[0].baseURL).toBe('https://api.example.test');
    expect(calls[0].headers.Authorization).toBe('Bearer tok-123');
    expect(calls[0].url).toBe('/api/projects');
  });

  it('sends no Authorization header when there is no token', async () => {
    const { result } = renderHook(() => useApi());

    await act(async () => {
      await result.current.get('/api/health');
    });

    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it('passes the query params, and a body for post, put and patch', async () => {
    const { result } = renderHook(() => useApi());

    await act(async () => {
      await result.current.get('/a', { page: 2, search: 'x' });
      await result.current.post('/b', { n: 1 });
      await result.current.put('/c', { n: 2 });
      await result.current.patch('/d', { n: 3 });
    });

    expect(calls.map((c) => [c.method, c.url])).toEqual([['get', '/a'], ['post', '/b'], ['put', '/c'], ['patch', '/d']]);
    expect(calls[0].params).toEqual({ page: 2, search: 'x' });
    expect(JSON.parse(calls[1].data)).toEqual({ n: 1 });
    expect(JSON.parse(calls[2].data)).toEqual({ n: 2 });
    expect(JSON.parse(calls[3].data)).toEqual({ n: 3 });
  });

  it('defaults to empty params and an empty body', async () => {
    const { result } = renderHook(() => useApi());

    await act(async () => {
      await result.current.get('/a');
      await result.current.post('/b');
    });

    expect(calls[0].params).toEqual({});
    expect(JSON.parse(calls[1].data)).toEqual({});
  });

  it('delete sends a JSON body only when one is given', async () => {
    const { result } = renderHook(() => useApi());

    await act(async () => {
      await result.current.delete('/x');
      await result.current.delete('/y', { confirm: true });
    });

    expect(calls[0].method).toBe('delete');
    expect(calls[0].data).toBeUndefined();
    expect(JSON.parse(calls[1].data)).toEqual({ confirm: true });
  });
});

describe('useApi : erreurs', () => {
  const rejectsWith = async (status, data) => {
    respond = (config) => fail(config, status, data);
    const { result } = renderHook(() => useApi());
    let caught;
    await act(async () => {
      try {
        await result.current.get('/x');
      } catch (e) {
        caught = e;
      }
    });
    return { caught, result };
  };

  it('throws an Error carrying the server message, the status and the validation details', async () => {
    const details = [{ field: 'name', message: 'Nom requis' }];

    const { caught, result } = await rejectsWith(400, { message: 'Données invalides', errors: details });

    expect(caught).toBeInstanceOf(Error);
    expect(caught.message).toBe('Données invalides');
    expect(caught.status).toBe(400);
    expect(caught.errors).toEqual(details);
    expect(result.current.error).toBe('Données invalides');
  });

  it('prefers message over error, and reads error when there is no message', async () => {
    expect((await rejectsWith(404, { message: 'A', error: 'B' })).caught.message).toBe('A');
    expect((await rejectsWith(404, { error: 'Outil non trouvé' })).caught.message).toBe('Outil non trouvé');
  });

  it('falls back to a generic message and no details when the body is empty', async () => {
    const { caught } = await rejectsWith(500, undefined);

    expect(caught.message).toBe('Une erreur est survenue');
    expect(caught.status).toBe(500);
    expect(caught.errors).toEqual([]);
  });

  it('has no status for a network failure', async () => {
    respond = () => Promise.reject(new axios.AxiosError('Network Error', 'ERR_NETWORK'));
    const { result } = renderHook(() => useApi());
    let caught;
    await act(async () => {
      try {
        await result.current.get('/x');
      } catch (e) {
        caught = e;
      }
    });

    expect(caught.status).toBeUndefined();
    expect(caught.message).toBe('Une erreur est survenue');
  });

  it('clears the previous error when the next request starts', async () => {
    respond = (config) => fail(config, 500, { message: 'Panne' });
    const { result } = renderHook(() => useApi());
    await act(async () => {
      await result.current.get('/x').catch(() => {});
    });
    expect(result.current.error).toBe('Panne');

    respond = (config) => Promise.resolve(ok(config));
    await act(async () => {
      await result.current.get('/x');
    });

    expect(result.current.error).toBeNull();
  });
});

describe('useApi : loading', () => {
  it('stays true until every concurrent request has finished', async () => {
    const pending = [];
    respond = (config) => new Promise((resolve) => pending.push(() => resolve(ok(config))));
    const { result } = renderHook(() => useApi());
    expect(result.current.loading).toBe(false);

    let first;
    let second;
    act(() => {
      first = result.current.get('/a');
      second = result.current.get('/b');
    });
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(result.current.loading).toBe(true);

    await act(async () => {
      pending[0]();
      await first;
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      pending[1]();
      await second;
    });
    expect(result.current.loading).toBe(false);
  });

  it('goes back to false after a failure', async () => {
    respond = (config) => fail(config, 500, {});
    const { result } = renderHook(() => useApi());

    await act(async () => {
      await result.current.get('/x').catch(() => {});
    });

    expect(result.current.loading).toBe(false);
  });
});

describe('useApi : identité des méthodes', () => {
  it('keeps the same functions across renders while the token is unchanged', () => {
    mockToken = 'same';
    const { result, rerender } = renderHook(() => useApi());
    const first = result.current;

    rerender();

    for (const name of ['get', 'post', 'patch', 'put', 'delete']) {
      expect(result.current[name]).toBe(first[name]);
    }
  });

  it('keeps them stable across loading changes too (they can sit in effect dependencies)', async () => {
    const { result } = renderHook(() => useApi());
    const get = result.current.get;

    await act(async () => {
      await result.current.get('/x');
    });

    expect(result.current.get).toBe(get);
  });

  it('gives new functions, bound to the new token, when the token changes', async () => {
    mockToken = 'old';
    const { result, rerender } = renderHook(() => useApi());
    const oldGet = result.current.get;

    mockToken = 'new';
    rerender();
    await act(async () => {
      await result.current.get('/x');
    });

    expect(result.current.get).not.toBe(oldGet);
    expect(calls[0].headers.Authorization).toBe('Bearer new');
  });
});
