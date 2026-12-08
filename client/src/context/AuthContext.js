// context/AuthContext.js
import React, { createContext, useState, useContext, useEffect } from 'react';
import { useRouter } from 'next/router';
import axios from 'axios';
import { jwtDecode } from 'jwt-decode';

const AuthContext = createContext();

// Chemin interne au Hub, ou null : "//hote" et "/\\hote" sont lus par les navigateurs comme un autre site
const internalPath = (path) =>
  typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\')
    ? path
    : null;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  
  // Initialiser l'authentification au chargement
  useEffect(() => {
    const initAuth = async () => {
      try {
        console.log("Initialisation de l'authentification");
        const storedToken = localStorage.getItem('token');
        console.log("Token dans localStorage:", storedToken ? "Présent" : "Absent");
        
        if (storedToken) {
          try {
            setToken(storedToken);
            
            // Essayer d'abord de décoder le token pour obtenir les informations de base
            try {
              const decoded = jwtDecode(storedToken);
              // Initialiser l'utilisateur avec les informations du token
              if (decoded.id) {
                setUser({
                  _id: decoded.id,
                  name: decoded.name,
                  email: decoded.email,
                  role: decoded.role || 'student'
                });
              }
            } catch (decodeError) {
              console.error('Erreur de décodage du token:', decodeError);
            }
            
            // Ensuite, récupérer les informations complètes de l'utilisateur
            console.log("Récupération des informations utilisateur");
            const response = await axios.get(`${process.env.NEXT_PUBLIC_API_URL}/api/users/me`, {
              headers: { Authorization: `Bearer ${storedToken}` }
            });
            
//            console.log("Réponse API:", response.data);
            setUser(response.data.data);
          } catch (error) {
            console.error('Erreur de chargement utilisateur:', error);
            // Ne déconnecter que sur un vrai rejet du token par le serveur (401/403).
            // Bug de prod du 2026-09-14 : une classe entière derrière une seule IP
            // école épuisait le rate limiter (429) au chargement, et CE catch
            // effaçait alors un token pourtant valide — déconnectant des étudiants
            // qui n'avaient rien fait de mal. Un 429/5xx/coupure réseau ne doit
            // jamais invalider une session : on garde le token (et le `user`
            // provisoire déjà posé par le décodage local ci-dessus) tel quel, la
            // page se resynchronisera au prochain appel une fois la charge retombée.
            const status = error.response?.status;
            if (status === 401 || status === 403) {
              localStorage.removeItem('token');
              setToken(null);
              setUser(null);
            }
          }
        } else {
          console.log("Aucun token trouvé");
        }
      } catch (e) {
        console.error("Erreur globale dans initAuth:", e);
      } finally {
        setLoading(false);
      }
    };
    
    initAuth();
  }, []);
  
  // Intercepter le token dans le callback OAuth (transmis via fragment #)
  useEffect(() => {
    if (router.pathname !== '/auth/callback') return;

    // Le token est dans le fragment (#token=...&redirectTo=...) — jamais envoyé au serveur
    const hash = typeof window !== 'undefined' ? window.location.hash.slice(1) : '';
    if (!hash) return;

    const params = new URLSearchParams(hash);
    const token = params.get('token');
    const redirectTo = params.get('redirectTo');

    if (token) {
      // Effacer le fragment de l'URL immédiatement pour éviter toute exposition
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', window.location.pathname);
      }

      localStorage.setItem('token', token);

      // Décodage immédiat du token pour obtenir les informations de base.
      // setUser est appelé AVANT setToken pour que le rôle soit disponible
      // quand setToken déclenche les useEffect dépendants (ex: auth/callback.js).
      try {
        const decoded = jwtDecode(token);
        setUser({
          _id: decoded.id,
          role: decoded.role || 'student'
        });
        setToken(token);

        // Récupération complète des informations utilisateur depuis l'API
        const fetchUserInfo = async () => {
          try {
            const response = await axios.get(`${process.env.NEXT_PUBLIC_API_URL}/api/users/me`, {
              headers: { Authorization: `Bearer ${token}` }
            });
            setUser(response.data.data);
          } catch (error) {
            console.error('Erreur lors du chargement des informations utilisateur:', error);
          }
        };
        fetchUserInfo();

        // Redirection sécurisée — localStorage a priorité (QR scan etc.),
        // puis le redirectTo du hash (défaut serveur), puis le rôle.
        const storedRedirect = localStorage.getItem('postLoginRedirect');
        if (storedRedirect) localStorage.removeItem('postLoginRedirect');

        // URLSearchParams a déjà décodé le fragment : surtout ne pas décoder une seconde fois
        // ("/%2Fhote" deviendrait "//hote", soit un autre site). Le contrôle porte sur la valeur finale.
        const safeLocal = internalPath(storedRedirect);
        const safeHash = internalPath(redirectTo);
        const safePath = safeLocal || safeHash || (decoded.role === 'admin' ? '/admin/dashboard' : '/dashboard');
        router.push(safePath);
      } catch (decodeError) {
        console.error("Erreur lors du décodage du token:", decodeError);
      }
    }
  }, [router]);
  
  // Déconnexion
  const logout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
    router.push('/');
  };
  
  // Vérifier si l'utilisateur est authentifié
  const isAuthenticated = !!token;
  
  // Vérifier si l'utilisateur est admin
  const isAdmin = user?.role === 'admin';
  
  return (
    <AuthContext.Provider value={{
      user,
      token,
      loading,
      isAuthenticated,
      isAdmin,
      logout
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);