import axios from 'axios';
import { fetchBlob, saveBlob } from './download';

jest.mock('axios');

// jsdom n'implémente pas Blob.text() (les navigateurs si) : double minimal
const blobOf = (text) => ({ text: async () => text });

describe('fetchBlob', () => {
  const savedUrl = process.env.NEXT_PUBLIC_API_URL;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = 'https://api.example.test';
    axios.get.mockReset();
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_API_URL = savedUrl;
  });

  it('asks for a blob from the API with the bearer token and returns the data', async () => {
    const data = new Blob(['pdf']);
    axios.get.mockResolvedValue({ data });

    const result = await fetchBlob('/api/ideas/1/deck', 'tok');

    expect(result).toBe(data);
    expect(axios.get).toHaveBeenCalledWith('/api/ideas/1/deck', {
      baseURL: 'https://api.example.test',
      responseType: 'blob',
      headers: { Authorization: 'Bearer tok' },
    });
  });

  it('sends no Authorization header without a token', async () => {
    axios.get.mockResolvedValue({ data: new Blob([]) });

    await fetchBlob('/api/x');

    expect(axios.get.mock.calls[0][1].headers).toEqual({});
  });

  it.each([
    ['message', { message: 'Accès refusé' }, 'Accès refusé'],
    ['error', { error: 'Fichier expiré' }, 'Fichier expiré'],
  ])('reads the %s of a JSON error body that arrives as a blob', async (_key, body, expected) => {
    axios.get.mockRejectedValue({ response: { status: 403, data: blobOf(JSON.stringify(body)) } });

    await expect(fetchBlob('/api/x', 't')).rejects.toMatchObject({ message: expected, status: 403 });
  });

  it('says the file is not found on a 404 without a readable body', async () => {
    axios.get.mockRejectedValue({ response: { status: 404, data: blobOf('<html>') } });

    await expect(fetchBlob('/api/x')).rejects.toMatchObject({ message: 'Fichier introuvable', status: 404 });
  });

  it('falls back to a generic message for other failures, including a network error', async () => {
    axios.get.mockRejectedValueOnce({ response: { status: 500, data: undefined } });
    axios.get.mockRejectedValueOnce(new Error('Network Error'));

    await expect(fetchBlob('/api/x')).rejects.toMatchObject({ message: 'Téléchargement impossible', status: 500 });
    await expect(fetchBlob('/api/x')).rejects.toMatchObject({ message: 'Téléchargement impossible', status: undefined });
  });

  it('prefers the server message over the generic one even on a 404', async () => {
    axios.get.mockRejectedValue({ response: { status: 404, data: blobOf('{"message":"Idée supprimée"}') } });

    await expect(fetchBlob('/api/x')).rejects.toMatchObject({ message: 'Idée supprimée' });
  });
});

describe('saveBlob', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    URL.createObjectURL = jest.fn(() => 'blob:fake');
    URL.revokeObjectURL = jest.fn();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('clicks a temporary download link with the given name, removes it, then frees the URL', () => {
    const clicked = [];
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      clicked.push({ href: this.href, download: this.download, rel: this.rel, inDom: document.body.contains(this) });
    });

    saveBlob(new Blob(['x']), 'deck.pdf');

    expect(clicked).toEqual([{ href: 'blob:fake', download: 'deck.pdf', rel: 'noopener', inDom: true }]);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
  });

  it('uses a default file name when none is given', () => {
    let name;
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      name = this.download;
    });

    saveBlob(new Blob(['x']));

    expect(name).toBe('fichier');
  });
});
