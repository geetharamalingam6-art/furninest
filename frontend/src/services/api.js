import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api',
  // Render free web services can take about a minute to wake after idle time.
  timeout: 90000,
  headers: {
    'Content-Type': 'application/json',
  },
})

function clearStoredSession() {
  window.localStorage.removeItem('furninest-access')
  window.localStorage.removeItem('furninest-refresh')
  window.localStorage.removeItem('furninest-user')
  window.dispatchEvent(new Event('furninest:session-expired'))
}

function retryWithoutAuthentication(request) {
  request._retry = true
  request.headers.delete('Authorization')
  clearStoredSession()
  return api(request)
}

api.interceptors.request.use((config) => {
  const accessToken = window.localStorage.getItem('furninest-access')
  const cartToken = window.localStorage.getItem('furninest-cart-token')
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`
  if (cartToken) config.headers['X-Cart-Token'] = cartToken
  return config
})

api.interceptors.response.use(
  (response) => {
    if (response.data?.guest_token) {
      window.localStorage.setItem('furninest-cart-token', response.data.guest_token)
    } else if (
      response.data?.guest_token === null
      && String(response.config.url).startsWith('/cart')
      && window.localStorage.getItem('furninest-access')
    ) {
      window.localStorage.removeItem('furninest-cart-token')
    }
    return response
  },
  async (error) => {
    const request = error.config
    const refreshToken = window.localStorage.getItem('furninest-refresh')
    const requestUrl = String(request?.url || '')
    const canHandleUnauthorized = error.response?.status === 401
      && request
      && !request._retry
      && !requestUrl.includes('/auth/login/')
      && !requestUrl.includes('/auth/register/')
      && !requestUrl.includes('/auth/token/refresh/')
      && !requestUrl.includes('/auth/logout/')

    if (!canHandleUnauthorized) return Promise.reject(error)

    request._retry = true
    if (!refreshToken) {
      if (
        !window.localStorage.getItem('furninest-access')
        && !request.headers.get('Authorization')
      ) {
        return Promise.reject(error)
      }
      return retryWithoutAuthentication(request)
    }

    try {
      const { data } = await axios.post(
        `${api.defaults.baseURL}/auth/token/refresh/`,
        { refresh: refreshToken },
        { timeout: api.defaults.timeout },
      )
      window.localStorage.setItem('furninest-access', data.access)
      if (data.refresh) window.localStorage.setItem('furninest-refresh', data.refresh)
      request.headers.Authorization = `Bearer ${data.access}`
      return api(request)
    } catch (refreshError) {
      if (![400, 401].includes(refreshError.response?.status)) {
        return Promise.reject(refreshError)
      }
      return retryWithoutAuthentication(request)
    }
  },
)

export default api
