const request = async (url, options = {}) => {
    const defaultHeaders = {
        'Content-Type': 'application/json'
    };

    const config = {
        ...options,
        headers: {
            ...defaultHeaders,
            ...options.headers,
        }
    };

    if (options.body instanceof FormData) {
        delete config.headers['Content-Type'];
    }

    // Gửi kèm httponly cookie – không cần và không nên đọc token từ JS
    config.credentials = 'same-origin';

    try {
        const response = await fetch('/api' + url, config);
        const contentType = response.headers.get('content-type');
        const data = contentType && contentType.includes('application/json') ? await response.json() : null;

        if (!response.ok) {
            // Auto-logout chỉ khi đang trong phiên làm việc (user đã đăng nhập), không phải lúc đang gọi /login
            if (response.status === 401 && window.app && window.app.user) {
                window.app.logout();
            }
            if (response.status === 503 && data && data.detail === "MAINTENANCE_MODE") {
                if (window.app && window.app.user) {
                    window.app.logout();
                    const maintenanceModal = document.getElementById('custom-maintenance-modal');
                    if (maintenanceModal) {
                        maintenanceModal.style.display = 'flex';
                    }
                }
            }
            throw { response: { data, status: response.status } };
        }

        return { data };
    } catch (error) {
        throw error;
    }
};

/**
 * Tải file export an toàn bằng cách gửi request kèm cookie xác thực
 * rồi tải xuống qua Blob URL – không để token lộ trên URL.
 */
const downloadFile = async (url, defaultFilename = 'export') => {
    const response = await fetch('/api' + url, { credentials: 'same-origin' });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw { response: { data, status: response.status } };
    }

    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');

    // Đọc tên file từ header Content-Disposition nếu có
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename[^;=\n]*=(['"])?(.*?)\1/i);
    link.download = match ? match[2] : defaultFilename;
    link.href = blobUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
};

window.API = {
    auth: {
        login: (credentials) => request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
        logout: () => request('/auth/logout', { method: 'POST' }),
        me: () => request('/auth/me', { method: 'GET' }),
        changePassword: (data) => request('/auth/change-password', { method: 'POST', body: JSON.stringify(data) })
    },
    ai: {
        chat: (data) => request('/ai/chat', { method: 'POST', body: JSON.stringify(data) }),
        chatReport: (data) => request('/ai/chat-report', { method: 'POST', body: JSON.stringify(data) })
    },
    departments: {
        getAll: () => request('/departments', { method: 'GET' }),
        create: (data) => request('/departments', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/departments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/departments/${id}`, { method: 'DELETE' })
    },
    directors: {
        getAll: () => request('/directors', { method: 'GET' }),
        create: (data) => request('/directors', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/directors/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/directors/${id}`, { method: 'DELETE' })
    },
    cycles: {
        getAll: () => request('/cycles', { method: 'GET' }),
        create: (data) => request('/cycles', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/cycles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/cycles/${id}`, { method: 'DELETE' }),
        updateStatus: (id, isActive) => request(`/cycles/${id}/status`, { method: 'PUT', body: JSON.stringify({ isActive }) })
    },
    users: {
        getAll: () => request('/users', { method: 'GET' }),
        create: (data) => request('/users', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        resetPassword: (id, newPassword) => request(`/users/${id}/password`, { method: 'PUT', body: JSON.stringify({ newPassword }) }),
        delete: (id) => request(`/users/${id}`, { method: 'DELETE' })
    },
    reports: {
        getAll: () => request('/reports', { method: 'GET' }),
        create: (data) => request('/reports', { method: 'POST', body: data instanceof FormData ? data : JSON.stringify(data) }),
        update: (id, data) => request(`/reports/${id}`, { method: 'PUT', body: data instanceof FormData ? data : JSON.stringify(data) }),
        approve: (id, status, feedback) => request(`/reports/${id}/approve`, { method: 'POST', body: JSON.stringify({ status, feedback }) }),
        delete: (id) => request(`/reports/${id}`, { method: 'DELETE' }),
        export: (cycleId, format) => downloadFile(`/reports/export/${cycleId}/${format}`, `BaoCao_${format}.${format === 'excel' ? 'xlsx' : format}`)
    },
    dashboard: {
        getStats: (cycleId) => request(`/dashboard/stats${cycleId ? '?cycleId=' + cycleId : ''}`, { method: 'GET' })
    },
    tasks: {
        getAll: (params) => {
            const query = new URLSearchParams(params).toString();
            return request(`/tasks${query ? '?' + query : ''}`, { method: 'GET' });
        },
        create: (data) => request('/tasks', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),
        export: (type, params = {}) => {
            let url = `/tasks/export/${type}`;
            const queryParams = {};
            if (params.month) queryParams.month = params.month;
            if (params.deptId) queryParams.deptId = params.deptId;
            if (params.progress) queryParams.progress = params.progress;
            if (params.search) queryParams.search = params.search;
            const qs = new URLSearchParams(queryParams).toString();
            return downloadFile(`${url}${qs ? '?' + qs : ''}`, `NhiemVu_Loai_${type}.xlsx`);
        },
        import: (type, formData) => request(`/tasks/import/${type}`, { method: 'POST', body: formData })
    },
    customFields: {
        getAll: () => request('/custom-fields', { method: 'GET' }),
        create: (data) => request('/custom-fields', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/custom-fields/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/custom-fields/${id}`, { method: 'DELETE' })
    },
    taskCategories: {
        getAll: () => request('/task-categories', { method: 'GET' }),
        create: (data) => request('/task-categories', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/task-categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/task-categories/${id}`, { method: 'DELETE' }),
        toggleLock: (id) => request(`/task-categories/${id}/toggle-lock`, { method: 'PATCH' })
    },
    reportCustomFields: {
        getAll: () => request('/report-custom-fields', { method: 'GET' }),
        create: (data) => request('/report-custom-fields', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => request(`/report-custom-fields/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
        delete: (id) => request(`/report-custom-fields/${id}`, { method: 'DELETE' })
    },
    auditLogs: {
        getAll: (params) => {
            const query = new URLSearchParams(params).toString();
            return request(`/audit-logs${query ? '?' + query : ''}`, { method: 'GET' });
        }
    },
    settings: {
        get: () => request('/settings', { method: 'GET' }),
        update: (data) => request('/settings', { method: 'PUT', body: JSON.stringify(data) })
    },
    documents: {
        getAll: () => request('/documents', { method: 'GET' }),
        upload: (formData) => request('/documents', { method: 'POST', body: formData }),
        update: (id, formData) => request(`/documents/${id}`, { method: 'PUT', body: formData }),
        delete: (id) => request(`/documents/${id}`, { method: 'DELETE' }),
        download: (id) => downloadFile(`/documents/${id}/download`)
    }
};
