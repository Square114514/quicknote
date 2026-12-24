import { client } from './query'
import axios from 'axios';

const DEFAULT_SERVER = 'http://localhost:3001';
const isNative = typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.();
function normalize(input) {
    if (!input) return '';
    try {
        const url = new URL(input.includes('://') ? input : 'https://' + input);
        if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return '';
        if (url.protocol === 'https:' || (!import.meta.env.PROD && url.protocol === 'http:')) return url.origin;
    } catch { return ''; }
    return '';
}
function getServerUrl() {
    if (!isNative && typeof window !== 'undefined') return window.location.origin;
    return normalize(localStorage.getItem('server_url')) ||
        normalize(import.meta.env.VITE_SERVER_URL) || (import.meta.env.PROD ? '' : DEFAULT_SERVER);
}
function setServerUrl(url) {
    const origin = normalize(url.trim());
    if (!origin) return '';
    if (isNative && origin !== getServerUrl()) clearAuth();
    localStorage.setItem('server_url', origin);
    api.defaults.baseURL = isNative ? origin + '/api' : '/api';
    return origin;
}
export function canUse(feature) {
    const user = getUser();
    return user?.role === 'admin' || !!user?.[feature + '_enabled'];
}

const api = axios.create({
    baseURL: isNative ? `${getServerUrl()}/api` : '/api',
    timeout: 65000,
});

api.interceptors.request.use(config => {
    if (isNative && !getServerUrl()) throw Error('请先设置 HTTPS 服务器地址');
    if (/^\/(ai\/|voice\/)/.test(config.url) && !config.headers['Idempotency-Key']) {
        config.headers['Idempotency-Key'] = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    }
    const token = localStorage.getItem('token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    if (config.url && String(config.url).includes('/share')) {
        config.headers['X-Share-Base-Url'] = getServerUrl().replace(/\/$/, '');
    }
    return config;
});

api.interceptors.response.use(
    res => {
        const body = res.data
        if (typeof body?.code === 'number' && body.code >= 400) {
            throw Object.assign(Error(body.message || '请求失败'), { response: res })
        }
        return body
    },
    err => {
        if (err.response?.status === 401 && err.config?.headers?.Authorization === 'Bearer ' + getToken()) {
            clearAuth();
            window.location.hash = '#/login';
        }
        err.message = err.response?.data?.message || err.message;
        return Promise.reject(err);
    }
);

export default api;

export { getServerUrl, setServerUrl };

export function setAuth(token, user) {
    if (getUser()?.id !== user.id) client.clear();
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
}

export function getUser() {
    try {
        return JSON.parse(localStorage.getItem('user'));
    } catch {
        return null;
    }
}

export function clearAuth() {
    client.clear();
    localStorage.removeItem('token');
    localStorage.removeItem('user');
}

export function updateUser(user) {
    localStorage.setItem('user', JSON.stringify(user));
}

export function getToken() {
    return localStorage.getItem('token');
}

export function isLoggedIn() {
    return !!localStorage.getItem('token');
}
