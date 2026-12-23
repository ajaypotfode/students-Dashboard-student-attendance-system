import axios, { AxiosError, type AxiosRequestConfig } from "axios";

declare module 'axios' {
    export interface AxiosRequestConfig {
        cacheKey?: string;
    }
}

const api = axios.create({
    baseURL: import.meta.env.VITE_BASE_URL
})

let isRefreshing = false;

const failedQeue: Array<{
    resolve: (value: any) => void,
    reject: (reason: any) => void
}> = [];


const processQeue = (error: unknown, token: string | null) => {
    failedQeue.forEach((prom) => {
        if (error) {
            prom.reject(error)
        } else {
            prom.resolve(token);
        }

    })
}

const cacheData = new Map<string, any>();

const authApiEndPoints = ['/auth']

api.interceptors.request.use(
    (config) => {
        const token = localStorage.getItem('studentToken')
        const requestedUrl = new URL(config.url!, config.baseURL).pathname;

        const isAuthApi = authApiEndPoints.some((path) => requestedUrl.startsWith(path));

        if (!isAuthApi && config.headers) {
            config.headers.Authorization = `Bearer ${token}`
        }

        const iscaching = config.method === 'get' && config.cacheKey

        if (iscaching) {
            const key = config.cacheKey
            if (key && cacheData.has(key)) {
                config.adapter = async () => {
                    return {
                        data: cacheData.get(key),
                        status: 200,
                        statusText: 'OK',
                        headers: config.headers,
                        config
                    }
                }
            }
        }

        return config
    },
    (error) => Promise.reject(error)
);


api.interceptors.response.use(
    (response) => {
        const config = response.config

        if (config.method === 'get' && config.cacheKey) {
            const key = config.cacheKey
            cacheData.set(key, response.data)
        }

        // if (config.cacheKey && (config.method === 'post' || config.method === 'update' || config.method === 'delete')) {
        //     for (const key of cacheData.keys()) {
        //         if (key.startsWith(config.cacheKey)) {
        //             cacheData.delete(key)
        //         }
        //     }
        // }

        return response
    },
    async (error: AxiosError) => {
        const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean };

        if (error.response?.status === 401 && !originalRequest._retry) {
            if (isRefreshing) {
                return new Promise((promiseResolve, promiseReject) => {
                    failedQeue.push({
                        resolve: (token: string) => {
                            if (originalRequest.headers) {
                                originalRequest.headers.Authorization = `Bearer ${token}`
                            }
                            promiseResolve(api(originalRequest));
                        },
                        reject: (err) => promiseReject(err)
                    })
                })
            }

            originalRequest._retry = true;
            isRefreshing = true;

            try {
                const refresh_token = localStorage.getItem("userRefreshToken");

                const res = await axios.post(`${import.meta.env.VITE_BASE_URL}/auth/refresh-token`, {
                    refresh_token
                });

                const newToken = res.data.token;

                localStorage.setItem("studentToken", newToken);

                api.defaults.headers.common["Authorization"] = `Bearer ${newToken}`;

                processQeue(null, newToken);

                return api(originalRequest);

            } catch (error) {
                processQeue(error, null);
                localStorage.removeItem('studentToken');
                localStorage.removeItem("userRefreshToken");
                window.location.href = '/login'
                return Promise.reject(error)
            } finally {
                isRefreshing = false;
            }

        }
        return Promise.reject(error)
    }
)



export default api