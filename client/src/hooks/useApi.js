// hooks/useApi.js
import { useState, useMemo, useCallback } from "react";
import axios from "axios";
import { useAuth } from "../context/AuthContext";

// Client axios lié à un jeton : recréé seulement quand le jeton change
const createClient = (token) => {
  const api = axios.create({
    baseURL: process.env.NEXT_PUBLIC_API_URL,
  });

  // Ajouter le token d'authentification
  api.interceptors.request.use((config) => {
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  // Intercepteur d'erreurs — enrichit l'erreur avec le détail des champs invalides
  api.interceptors.response.use(
    (response) => response,
    (axiosError) => {
      const data = axiosError.response?.data;
      console.error("API Error:", data || axiosError.message);

      // Créer une erreur enrichie avec les détails de validation
      const err = new Error(
        data?.message || data?.error || "Une erreur est survenue"
      );
      err.status = axiosError.response?.status;
      // `errors` = tableau [{champ: message}, ...] renvoyé par express-validator
      err.errors = data?.errors || [];
      throw err;
    }
  );

  return api;
};

// Les méthodes get/post/patch/put/delete gardent la même identité tant que le jeton ne change
// pas : elles peuvent figurer dans les dépendances de useEffect et useCallback.
export const useApi = () => {
  const { token } = useAuth();
  // Nombre de requêtes en cours : `loading` reste vrai tant que l'une d'elles n'est pas terminée
  const [pending, setPending] = useState(0);
  const [error, setError] = useState(null);

  const api = useMemo(() => createClient(token), [token]);

  const run = useCallback(
    async (call) => {
      setPending((n) => n + 1);
      setError(null);

      try {
        const response = await call(api);
        return response.data;
      } catch (err) {
        setError(err.message);
        throw err;
      } finally {
        setPending((n) => n - 1);
      }
    },
    [api]
  );

  const get = useCallback((url, params = {}) => run((c) => c.get(url, { params })), [run]);
  const post = useCallback((url, data = {}) => run((c) => c.post(url, data)), [run]);
  const patch = useCallback((url, data = {}) => run((c) => c.patch(url, data)), [run]);
  const put = useCallback((url, data = {}) => run((c) => c.put(url, data)), [run]);
  // Corps JSON facultatif, ex. confirmation de purge
  const deleteRequest = useCallback(
    (url, data) => run((c) => c.delete(url, data === undefined ? undefined : { data })),
    [run]
  );

  return {
    get,
    post,
    patch,
    put,
    delete: deleteRequest,
    loading: pending > 0,
    error,
  };
};
