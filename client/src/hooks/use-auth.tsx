import { retryRead } from '@/lib/connectivity';
import { createContext, useContext, useState, useEffect, ReactNode, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { setQueryCacheUser } from '@/lib/queryClient';
import { clearSessionCredentials, getSessionUserId } from '@/lib/offline-session';
import { startBackgroundSync } from '@/lib/background-sync';
import { fetchWithTimeout } from '@/lib/request';
import { cacheAuthCredentials, attemptOfflineLogin, updateCachedUser } from "@/lib/offline-auth";
import type { LoginData } from "@shared/schema";

interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  role: string;
  schoolId?: string;
  permissions?: string[] | null;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isOfflineMode: boolean;
  sessionCheckFailed: boolean;
  retrySession: () => void;
  login: (data: LoginData) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const INACTIVITY_TIMEOUT = 4 * 60 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => {
    const forceLogout = localStorage.getItem('force_logout');
    const loggedOutToken = localStorage.getItem('logged_out_token');
    
    const currentToken = localStorage.getItem('auth_token');
    const portalExit = Number(localStorage.getItem('portal_exit_timestamp') || 0);
    const portalSessionExpired = !!portalExit && Date.now() - portalExit > 300000;
    localStorage.removeItem('portal_exit_timestamp');
    if (portalSessionExpired || forceLogout === 'true' || currentToken && currentToken === loggedOutToken) {
      clearSessionCredentials();
      setQueryCacheUser(null);
      localStorage.removeItem('force_logout');
      return null;
    }
    return currentToken;
  });
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [offlineUser, setOfflineUser] = useState<AuthUser | null>(null);
  const queryClient = useQueryClient();
  const lastActivityRef = useRef<number>(Date.now());
  const inactivityTimerRef = useRef<number | null>(null);
  const loginIdentifierRef = useRef<string>('');

  const { data: user, isLoading, error, refetch } = useQuery({
    queryKey: ['/api/auth/me'],
    enabled: !!token && !isOfflineMode,
    retry: retryRead,
    retryDelay: 300,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    staleTime: 0,
    gcTime: 0,
  });
  
  useEffect(() => {
    const expire = () => {
      setToken(null);
      setIsOfflineMode(false);
      setOfflineUser(null);
      setQueryCacheUser(null);
    };
    window.addEventListener('app:session-expired', expire);
    if (error?.message?.includes('401') && navigator.onLine) clearSessionCredentials();
    return () => window.removeEventListener('app:session-expired', expire);
  }, [error]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'auth_token') return;
      setQueryCacheUser(getSessionUserId());
      setToken(localStorage.getItem('auth_token'));
      setOfflineUser(null);
      setIsOfflineMode(false);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const effectiveUser = isOfflineMode ? offlineUser : (user as AuthUser | null);

  useEffect(() => {
    if (user && loginIdentifierRef.current) {
      const authUser = user as AuthUser;
      updateCachedUser(loginIdentifierRef.current, {
        id: authUser.id,
        email: authUser.email,
        firstName: authUser.firstName,
        middleName: authUser.middleName,
        lastName: authUser.lastName,
        role: authUser.role,
        schoolId: authUser.schoolId,
        permissions: authUser.permissions,
      });
    }
  }, [user]);

  useEffect(() => {
    if (isOfflineMode && navigator.onLine && token) {
      fetchWithTimeout('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` },
      }).then(res => {
        if (res.ok) {
          setIsOfflineMode(false);
          setOfflineUser(null);
          queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] });
        }
      }).catch(() => {});
    }
    const handleOnline = () => {
      if (isOfflineMode && token) {
        fetchWithTimeout('/api/auth/me', {
          headers: { 'Authorization': `Bearer ${token}` },
        }).then(res => {
          if (res.ok) {
            setIsOfflineMode(false);
            setOfflineUser(null);
            queryClient.invalidateQueries({ queryKey: ['/api/auth/me'] });
          }
        }).catch(() => {});
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isOfflineMode, token]);

  const loginMutation = useMutation({
    mutationFn: async (data: LoginData) => {
      loginIdentifierRef.current = data.email;

      if (navigator.onLine) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 8000);

          let response: Response;
          try {
            response = await fetchWithTimeout('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data),
              signal: controller.signal,
            });
            clearTimeout(timeoutId);
          } catch (fetchErr: any) {
            clearTimeout(timeoutId);
            const isNetworkError = fetchErr?.name === 'AbortError' || fetchErr?.name === 'TypeError';
            if (isNetworkError) {
              const offlineResult = await attemptOfflineLogin(data.email, data.password);
              if (offlineResult) {
                return { token: offlineResult.token, user: offlineResult.user, offlineMode: true };
              }
            }
            throw fetchErr;
          }

          if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Login failed');
          }

          const result = await response.json();

          cacheAuthCredentials(data.email, data.password, result.token, result.user).catch(() => {});

          return { ...result, offlineMode: false };
        } catch (err: any) {
          if (err.message === 'Login failed' || err.message === 'Invalid credentials') {
            throw err;
          }
          const offlineResult = await attemptOfflineLogin(data.email, data.password);
          if (offlineResult) {
            return { token: offlineResult.token, user: offlineResult.user, offlineMode: true };
          }
          throw err;
        }
      }

      const offlineResult = await attemptOfflineLogin(data.email, data.password);
      if (offlineResult) {
        return { token: offlineResult.token, user: offlineResult.user, offlineMode: true };
      }
      throw new Error('No internet connection and no cached credentials found. Please connect to the internet to log in.');
    },
    onSuccess: (data) => {
      setQueryCacheUser(data.user.id);
      localStorage.setItem('auth_token', data.token);
      for (const key of ['force_logout','logout_timestamp','logged_out_token','logout_reason']) localStorage.removeItem(key);
      setToken(data.token);

      if (data.offlineMode) {
        setIsOfflineMode(true);
        setOfflineUser(data.user);
      } else {
        setIsOfflineMode(false);
        setOfflineUser(null);

        queryClient.setQueryData(['/api/auth/me'], data.user);
      }
    },
  });

  const logout = async (reason: 'manual' | 'offline' | 'inactivity' = 'manual') => {
    if (reason === 'offline' && !navigator.onLine) {
      return;
    }

    const timestamp = Date.now();
    
    console.log(`🔐 Security logout triggered: ${reason}`);
    
    try {
      await fetchWithTimeout('/api/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });
    } catch (error) {
      console.error('Server logout failed:', error);
    }
    
    const authToken = localStorage.getItem('auth_token');
    clearSessionCredentials();
    localStorage.setItem('logout_timestamp', timestamp.toString());
    localStorage.setItem('logged_out_token', authToken || 'no_token');
    localStorage.setItem('logout_reason', reason);
    setQueryCacheUser(null);
    setToken(null);
    setIsOfflineMode(false);
    setOfflineUser(null);

    window.location.replace(`/portal/login?forced_logout=${timestamp}&reason=${reason}`);
  };

  useEffect(() => {
    if (!effectiveUser?.id || !token) return;
    setQueryCacheUser(effectiveUser.id);
    // Authentication is the authority for the new namespace. Retain this
    // freshly verified identity when switching away from a prior read cache.
    if (!isOfflineMode) queryClient.setQueryData(['/api/auth/me'], effectiveUser);
    // Retry pending writes only; normal page reads are fetched on demand.
    return startBackgroundSync(queryClient);
  }, [effectiveUser?.id, token, queryClient]);

  useEffect(() => {
    if (!token || !effectiveUser) return;

    const resetActivity = () => {
      lastActivityRef.current = Date.now();
      
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
      }
      
      inactivityTimerRef.current = window.setTimeout(() => {
        if (navigator.onLine) {
          console.warn('⏰ Inactivity timeout - logging out for security');
          logout('inactivity');
        }
      }, INACTIVITY_TIMEOUT);
    };

    const events = ['mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach(event => {
      document.addEventListener(event, resetActivity, { passive: true });
    });

    resetActivity();

    return () => {
      events.forEach(event => {
        document.removeEventListener(event, resetActivity);
      });
      if (inactivityTimerRef.current) {
        window.clearTimeout(inactivityTimerRef.current);
      }
    };
  }, [token, effectiveUser]);

  useEffect(() => {
    if (token) {
      (window as any).__auth_token = token;
    }
  }, [token]);

  const value: AuthContextType = {
    user: effectiveUser,
    isLoading: isLoading && !isOfflineMode,
    isAuthenticated: !!effectiveUser,
    isOfflineMode,
    sessionCheckFailed: !!token && !effectiveUser && !!error && !isOfflineMode,
    retrySession: () => { void refetch(); },
    login: loginMutation.mutateAsync,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
