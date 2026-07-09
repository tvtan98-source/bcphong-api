class App {
    constructor() {
        this.user = null;
        this.departments = [];
        this.directors = [];
        this.cycles = [];
        this.reports = [];
        this.users = [];
        this.tasks = [];
        this.taskViewMode = 'detail';
        this.dashboardTasks = [];
        this.taskCategories = [];
        this.reportCustomFields = [];
        this.cycleStats = null;
        this.currentPage = 1;
        this.itemsPerPage = 20;
        this.settings = {};
        
        this.init();
    }

    async init() {
        this.bindEvents();
        this.startClock();
        
        // Check session
        try {
            const res = await window.API.auth.me();
            this.user = res.data.user;
            this.showMainView();
            await this.loadInitialData();
            this.initMonthPickers();
        } catch (e) {
            this.showLoginView();
        }
    }

    initMonthPickers() {
        if (typeof flatpickr !== 'undefined' && typeof monthSelectPlugin !== 'undefined') {
            flatpickr(".month-picker:not(.flatpickr-input)", {
                plugins: [
                    monthSelectPlugin({
                        shorthand: true, 
                        dateFormat: "Y-m",
                        altFormat: "m/Y",
                        theme: "light" 
                    })
                ],
                locale: "vn",
                altInput: true,
                altInputClass: "form-control"
            });
        }
    }

    bindEvents() {
        // Login
        document.getElementById('login-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const u = document.getElementById('username').value;
            const p = document.getElementById('password').value;
            try {
                const res = await window.API.auth.login({ username: u, password: p });
                if (res.data.token) localStorage.setItem('token', res.data.token);
                this.user = res.data.user;
                this.showToast('Đăng nhập thành công', 'success');
                this.showMainView();
                await this.loadInitialData();
            } catch (err) {
                let msg = (err.response && err.response.data && (err.response.data.detail || err.response.data.error)) || 'Đăng nhập thất bại. Vui lòng thử lại.';
                if (msg === "MAINTENANCE_MODE") {
                    msg = "Hệ thống đang bảo trì. thầy/ cô vui lòng quay lại sau.";
                }
                document.getElementById('login-error').innerText = msg;
            }
        });

        // Logout
        document.getElementById('btn-logout').addEventListener('click', () => this.logout());

        // Change Password
        const cpForm = document.getElementById('change-password-form');
        if (cpForm) {
            cpForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const oldPassword = document.getElementById('cp-old-password').value;
                const newPassword = document.getElementById('cp-new-password').value;
                const confirmPassword = document.getElementById('cp-confirm-password').value;

                if (newPassword !== confirmPassword) {
                    this.showToast('Mật khẩu xác nhận không khớp.', 'error');
                    return;
                }

                try {
                    await window.API.auth.changePassword({ oldPassword, newPassword });
                    this.showToast('Đổi mật khẩu thành công.', 'success');
                    window.closeModal('change-password-modal');
                    cpForm.reset();
                } catch (err) {
                    this.showToast((err.response && err.response.data && err.response.data.error) || 'Đổi mật khẩu thất bại.', 'error');
                }
            });
        }

        // Navigation
        document.querySelectorAll('.nav-links li').forEach(li => {
            li.addEventListener('click', (e) => {
                const target = e.currentTarget.getAttribute('data-target');
                if (!target) return;
                document.querySelectorAll('.nav-links li').forEach(el => el.classList.remove('active'));
                e.currentTarget.classList.add('active');
                
                this.switchSection(target);
            });
        });

        // Modals
        document.querySelectorAll('.close-modal').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.target.closest('.modal').classList.remove('active');
            });
        });



        // Cycle form submit
        const cycleForm = document.getElementById('cycle-form');
        if (cycleForm) cycleForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.saveCycle();
        });

        // Report form
        document.getElementById('btn-create-report').addEventListener('click', () => {
            this.openReportModal();
        });

        document.getElementById('report-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.saveReport('PENDING'); // Submit
        });

        const btnSaveDraft = document.getElementById('btn-save-draft');
        if (btnSaveDraft) btnSaveDraft.addEventListener('click', async () => {
            if (document.getElementById('report-form').checkValidity()) {
                await this.saveReport('DRAFT');
            } else {
                document.getElementById('report-form').reportValidity();
            }
        });
        
        const btnApprove = document.getElementById('btn-approve-report');
        if (btnApprove) btnApprove.addEventListener('click', async () => {
            await this.reviewReport('APPROVED');
        });
        
        const btnReject = document.getElementById('btn-reject-report');
        if (btnReject) btnReject.addEventListener('click', async () => {
            await this.reviewReport('REJECTED');
        });

        const btnUpdateReport = document.getElementById('btn-update-report');
        if (btnUpdateReport) btnUpdateReport.addEventListener('click', async () => {
            if (document.getElementById('report-form').checkValidity()) {
                await this.saveReport('APPROVED');
            } else {
                document.getElementById('report-form').reportValidity();
            }
        });

        // Tasks events
        const btnCreateTask = document.getElementById('btn-create-task');
        if (btnCreateTask) {
            btnCreateTask.addEventListener('click', () => {
                this.openTaskModal();
            });
        }
        
        const taskForm = document.getElementById('task-form');
        if (taskForm) {
            taskForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.saveTask();
            });
        }
        
        const importForm = document.getElementById('import-task-form');
        if (importForm) {
            importForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const type = document.getElementById('filter-task-type').value || 1;
                const file = document.getElementById('import-file').files[0];
                if (!file) return;
                const formData = new FormData();
                formData.append('file', file);
                try {
                    const res = await window.API.tasks.import(type, formData);
                    this.showToast(res.data.message, 'success');
                    alert(res.data.message); // Hiển thị số bản ghi import cho người dùng thấy rõ
                    document.getElementById('import-task-modal').classList.remove('active');
                    await this.loadTasks();
                } catch(err) {
                    const errMsg = (err.response && err.response.data && err.response.data.error) ? err.response.data.error : 'Lỗi import file Excel';
                    this.showToast(errMsg, 'error');
                    alert(errMsg);
                }
            });
        }

        // Custom Fields events
        const cfForm = document.getElementById('custom-field-form');
        if (cfForm) {
            cfForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const data = {
                    taskType: document.getElementById('cf-task-type').value,
                    fieldName: document.getElementById('cf-name').value,
                    fieldLabel: document.getElementById('cf-label').value,
                    fieldCategory: document.getElementById('cf-category').value,
                    fieldType: document.getElementById('cf-type').value,
                    isRequired: document.getElementById('cf-required').checked
                };
                const id = document.getElementById('cf-id').value;
                try {
                    if (id) {
                        await window.API.customFields.update(id, data);
                        this.showToast('Cập nhật trường động thành công');
                    } else {
                        await window.API.customFields.create(data);
                        this.showToast('Thêm trường động thành công');
                    }
                    document.getElementById('custom-field-modal').classList.remove('active');
                    await this.loadCustomFields();
                } catch(err) {
                    let msg = 'Lỗi';
                    if (err.response && err.response.data) {
                        const d = err.response.data;
                        if (d.error) {
                            msg = typeof d.error === 'string' ? d.error : JSON.stringify(d.error);
                        } else if (d.detail) {
                            if (Array.isArray(d.detail)) {
                                msg = d.detail.map(e => e.msg).join(', ');
                            } else {
                                msg = typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail);
                            }
                        }
                    }
                    this.showToast(msg, 'error');
                }
            });
        }

        // Report Custom Fields events
        const rcfForm = document.getElementById('report-cf-form');
        if (rcfForm) {
            rcfForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const data = {
                    reportType: document.getElementById('rcf-report-type').value,
                    fieldKey: document.getElementById('rcf-name').value,
                    fieldLabel: document.getElementById('rcf-label').value,
                    fieldType: document.getElementById('rcf-type').value,
                    isRequired: document.getElementById('rcf-required').checked
                };
                const id = document.getElementById('rcf-id').value;
                try {
                    if (id) {
                        await window.API.reportCustomFields.update(id, data);
                        this.showToast('Cập nhật trường động báo cáo thành công');
                    } else {
                        await window.API.reportCustomFields.create(data);
                        this.showToast('Thêm trường động báo cáo thành công');
                    }
                    document.getElementById('report-cf-modal').classList.remove('active');
                    await this.loadReportCustomFields();
                } catch(err) {
                    this.showToast((err.response && err.response.data && (err.response.data.error || err.response.data.detail)) || 'Lỗi', 'error');
                }
            });
        }

        // Settings Form
        const settingsForm = document.getElementById('settings-form');
        if (settingsForm) {
            settingsForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const type = document.getElementById('setting-report-type') ? document.getElementById('setting-report-type').value : 'WEEK';
                const reportLabels = { ...((this.settings && this.settings.reportLabels) || {}) };
                if (reportLabels.mainAgencyWorks && typeof reportLabels.mainAgencyWorks === 'string') {
                    // Migrate old flat structure
                    const old = { ...reportLabels };
                    Object.keys(reportLabels).forEach(k => delete reportLabels[k]);
                    reportLabels.WEEK = old;
                }
                reportLabels[type] = {
                    mainAgencyWorks: document.getElementById('setting-mainAgencyWorks').value,
                    mainDepartmentWorks: document.getElementById('setting-mainDepartmentWorks').value,
                    focusWorksThisWeek: document.getElementById('setting-focusWorksThisWeek').value,
                    digitalTransformationWorks: document.getElementById('setting-digitalTransformationWorks').value
                };
                
                try {
                    await window.API.settings.update({ reportLabels });
                    this.showToast('Cập nhật cài đặt thành công');
                    await this.loadInitialData(); // Reload settings
                } catch(err) {
                    this.showToast('Cập nhật thất bại', 'error');
                }
            });
        }

        const tcForm = document.getElementById('task-category-form');
        if (tcForm) {
            tcForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.saveTaskCategory();
            });
        }

        // Tùy biến modern-select: Cho phép click vào icon để mở select/input
        document.addEventListener('click', (e) => {
            const modernSelect = e.target.closest('.modern-select');
            if (modernSelect) {
                const select = modernSelect.querySelector('select');
                const input = modernSelect.querySelector('input.month-picker, input[type="date"]');
                
                if (e.target !== select && e.target !== input) {
                    if (select && typeof select.showPicker === 'function') {
                        try { select.showPicker(); } catch (err) {}
                    } else if (input) {
                        if (input._flatpickr) {
                            input._flatpickr.open();
                        } else if (typeof input.showPicker === 'function') {
                            try { input.showPicker(); } catch (err) {}
                        } else {
                            input.focus();
                        }
                    }
                }
            }
        });

        // Document form submit
        const docForm = document.getElementById('document-form');
        if (docForm) {
            docForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.saveDocument();
            });
        }
    }

    startClock() {
        setInterval(() => {
            const now = new Date();
            document.getElementById('clock').innerText = now.toLocaleString('vi-VN');
        }, 1000);
    }

    showToast(msg, type = 'success') {
        const toast = document.getElementById('toast');
        toast.innerHTML = type === 'success' ? `<i class="fas fa-check-circle text-success"></i> ${msg}` : `<i class="fas fa-exclamation-circle text-danger"></i> ${msg}`;
        toast.className = `toast show ${type}`;
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    showLoginView() {
        document.getElementById('login-view').classList.add('active');
        document.getElementById('login-view').classList.remove('hidden');
        document.getElementById('main-view').classList.add('hidden');
        document.getElementById('main-view').classList.remove('active');
    }

    showMainView() {
        document.getElementById('login-view').classList.add('hidden');
        document.getElementById('login-view').classList.remove('active');
        document.getElementById('main-view').classList.add('active');
        document.getElementById('main-view').classList.remove('hidden');

        // Setup user info
        document.getElementById('user-fullname').innerText = this.user.fullName;
        document.getElementById('user-role').innerText = this.user.role === 'ADMIN' ? 'Quản trị viên' : 'Lãnh đạo Phòng';

        // Apply role based visibility
        document.querySelectorAll('.admin-only').forEach(el => el.style.display = this.user.role === 'ADMIN' ? '' : 'none');
        document.querySelectorAll('.leader-only').forEach(el => el.style.display = this.user.role === 'LEADER' ? '' : 'none');
        document.querySelectorAll('.admin-only-col').forEach(el => el.style.display = this.user.role === 'ADMIN' ? 'table-cell' : 'none');
        
        // Reset navigation
        document.querySelector('.nav-links li[data-target="dashboard"]').click();
    }

    async logout() {
        try {
            await window.API.auth.logout();
        } catch(e) {}
        localStorage.removeItem('token');
        this.user = null;
        this.showLoginView();
    }

    async loadInitialData() {
        try {
            const [deptRes, dirRes, cycleRes, tcRes, rcfRes, settingsRes] = await Promise.all([
                window.API.departments.getAll(),
                window.API.directors.getAll(),
                window.API.cycles.getAll(),
                window.API.taskCategories.getAll(),
                window.API.reportCustomFields.getAll(),
                window.API.settings.get()
            ]);
            this.departments = deptRes.data;
            this.directors = dirRes.data;
            this.cycles = cycleRes.data;
            this.taskCategories = tcRes.data;
            this.reportCustomFields = rcfRes.data;
            this.settings = settingsRes.data;
            
            this.applySettingsToUI();
            
            // Populate cycle select for reports
            const cycleSelect = document.getElementById('report-cycle');
            const exportCycleSelect = document.getElementById('export-cycle-select');
            const filterCycleSelect = document.getElementById('filter-cycle');
            const filterDeptSelect = document.getElementById('filter-dept');
            const filterCycleDashboard = document.getElementById('filter-cycle-dashboard');
            const filterDeptDashboard = document.getElementById('filter-dept-dashboard');
            const dashboardCycleFilter = document.getElementById('dashboard-cycle-filter');
            const filterTaskDeptSelect = document.getElementById('filter-task-dept');
            const filterTaskDeptDashboard = document.getElementById('filter-task-dept-dashboard');
            const filterTaskDirectorSelect = document.getElementById('filter-task-director');
            
            const cycleOptions = this.cycles.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
            const deptOptions = '<option value="">-- Tất cả phòng ban --</option>' + this.departments.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
            const directorOptions = '<option value="">-- Tất cả người chỉ đạo --</option>' + this.directors.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
            const typeOptions = '<option value="1">Theo chỉ đạo UBND</option><option value="2">Theo CTCT năm</option><option value="3">Theo TBKL BGĐ</option>';

            if (cycleSelect) cycleSelect.innerHTML = cycleOptions;
            if (exportCycleSelect) exportCycleSelect.innerHTML = cycleOptions;
            if (filterCycleSelect) filterCycleSelect.innerHTML = '<option value="">-- Tất cả chu kỳ --</option>' + cycleOptions;
            if (filterDeptSelect) filterDeptSelect.innerHTML = deptOptions;
            if (filterCycleDashboard) filterCycleDashboard.innerHTML = '<option value="">-- Tất cả chu kỳ --</option>' + cycleOptions;
            if (filterDeptDashboard) filterDeptDashboard.innerHTML = deptOptions;
            if (filterTaskDeptSelect) filterTaskDeptSelect.innerHTML = deptOptions;
            if (filterTaskDeptDashboard) filterTaskDeptDashboard.innerHTML = deptOptions;
            if (filterTaskDirectorSelect) filterTaskDirectorSelect.innerHTML = directorOptions;
            if (dashboardCycleFilter) dashboardCycleFilter.innerHTML = '<option value="">-- Chu kỳ hiện tại --</option>' + cycleOptions;
            
            const synthesizeCycle = document.getElementById('synthesize-cycle-select');
            if (synthesizeCycle) synthesizeCycle.innerHTML = '<option value="">-- Chọn chu kỳ --</option>' + cycleOptions;

            const t1 = document.getElementById('filter-task-type');
            const t2 = document.getElementById('filter-task-type-dashboard');
            if (t1) t1.innerHTML = typeOptions;
            if (t2) t2.innerHTML = '<option value="">-- Tất cả loại --</option>' + typeOptions;

            this.populateTaskCategoryDropdowns();

            // Kiểm tra deadline
            setTimeout(() => this.checkDeadlineTasks(), 1000);

        } catch (e) {
            console.error("Failed to load initial data", e);
        }
    }

    async checkDeadlineTasks() {
        try {
            const parseTaskDate = (dStr) => {
                if (!dStr) return null;
                const p = dStr.split(/[-/]/);
                if (p.length === 3) {
                    if (p[0].length === 4) return new Date(p[0], p[1] - 1, p[2]);
                    return new Date(p[2], p[1] - 1, p[0]);
                }
                return new Date(dStr);
            };

            const res = await window.API.tasks.getAll({});
            const tasks = res.data;
            const now = new Date();
            const threeDaysLater = new Date();
            threeDaysLater.setDate(now.getDate() + 3);
            
            let targetTasks = tasks.filter(t => {
                // Ignore completed tasks
                if (parseInt(t.tien_do_thuc_hien) === 3 || parseInt(t.tien_do_thuc_hien) === 4) return false;
                
                const taskDeadlineStr = t.thoi_han_hoan_thanh || t.thoi_han_yeu_cau;
                if (!taskDeadlineStr) return false;
                
                const deadline = parseTaskDate(taskDeadlineStr);
                if (isNaN(deadline.getTime())) return false; // Ensure valid date
                return deadline <= threeDaysLater;
            });
            
            if (this.user.role === 'LEADER' && this.user.departmentId) {
                targetTasks = targetTasks.filter(t => t.phong_chu_tri_id === this.user.departmentId);
            }
            
            const listDiv = document.getElementById('deadline-tasks-list');
            const badge = document.getElementById('notification-badge');

            if (targetTasks.length > 0) {
                let html = `
                <table class="data-table" style="width: 100%; font-size: 0.9rem;">
                    <thead>
                        <tr>
                            <th>Nhiệm vụ</th>
                            <th>Loại Nhiệm vụ</th>
                            <th>Phòng ban</th>
                            <th>Thời hạn</th>
                        </tr>
                    </thead>
                    <tbody>
                `;
                
                targetTasks.forEach(t => {
                    const dept = this.departments.find(d => d.id === t.phong_chu_tri_id);
                    const deptName = dept ? dept.name : '';
                    const cat = this.taskCategories.find(c => String(c.id) === String(t.taskType));
                    const catName = cat ? cat.name : 'Khác';
                    
                    let deadlineStr = '';
                    let styleColor = '';
                    const taskDeadlineStr = t.thoi_han_hoan_thanh || t.thoi_han_yeu_cau;
                    
                    if (taskDeadlineStr) {
                        const dt = parseTaskDate(taskDeadlineStr);
                        let dateStr = taskDeadlineStr;
                        if (!isNaN(dt.getTime())) {
                            dateStr = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
                        } else {
                            // If still invalid, just fallback to string
                        }
                        const today = new Date();
                        today.setHours(0,0,0,0);
                        const deadline = new Date(dt);
                        deadline.setHours(0,0,0,0);
                        const diffTime = deadline - today;
                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                        
                        if (diffDays > 0) { deadlineStr = `${dateStr} (Còn ${diffDays} ngày)`; styleColor = 'var(--info)'; }
                        else if (diffDays === 0) { deadlineStr = `${dateStr} (Đến hạn hôm nay)`; styleColor = 'var(--warning)'; }
                        else { deadlineStr = `${dateStr} (Trễ ${Math.abs(diffDays)} ngày)`; styleColor = 'var(--danger)'; }
                    }
                    
                    const taskName = t.noi_dung || t.trich_yeu || t.thong_bao_ket_luan || 'Chưa có tên';
                    
                    html += `
                        <tr>
                            <td>
                                <a href="#" onclick="window.app.openTaskModal('${t.id}'); document.getElementById('deadline-notification-modal').classList.remove('active'); return false;" style="color: var(--primary); text-decoration: none; font-weight: 500;" title="Nhấp để cập nhật tiến độ/nội dung">
                                    ${taskName.length > 80 ? taskName.substring(0, 80) + '...' : taskName}
                                </a>
                            </td>
                            <td><span class="badge" style="background: var(--light-bg); color: var(--text-main); font-size: 0.8rem; border: 1px solid var(--border-color);">${catName}</span></td>
                            <td>${deptName}</td>
                            <td style="color: ${styleColor}; font-weight: bold;">
                                ${deadlineStr}
                            </td>
                        </tr>
                    `;
                });
                
                html += `</tbody></table>`;
                if (listDiv) listDiv.innerHTML = html;
                
                if (badge) {
                    badge.innerText = targetTasks.length;
                    badge.style.display = 'inline-block';
                }
                
                if (sessionStorage.getItem('deadlinePopupShown') !== 'true') {
                    document.getElementById('deadline-notification-modal').classList.add('active');
                    sessionStorage.setItem('deadlinePopupShown', 'true');
                }
            } else {
                if (listDiv) listDiv.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-light);">Không có nhiệm vụ nào sắp đến hạn hoặc quá hạn.</div>`;
                if (badge) badge.style.display = 'none';
            }
            
        } catch(e) {
            console.error('Error checking deadline tasks:', e);
        }
    }

    loadSettingsFormForType(type) {
        if (!this.settings) this.settings = {};
        if (!this.settings.reportLabels) this.settings.reportLabels = {};
        
        let cycleText = "tuần này";
        if (type === 'MONTH') cycleText = "tháng này";
        if (type === 'QUARTER') cycleText = "quý này";
        if (type === 'YEAR') cycleText = "năm nay";

        const defaultLabels = {
            mainAgencyWorks: "I. Công tác chính của cơ quan",
            mainDepartmentWorks: "II. Công tác chính của các phòng ban",
            focusWorksThisWeek: "III. Công tác trọng tâm " + cycleText,
            digitalTransformationWorks: "IV. Công tác chuyển đổi số"
        };
        
        let labels = this.settings.reportLabels;
        if (labels && labels.mainAgencyWorks && typeof labels.mainAgencyWorks === 'string') {
            labels = labels; // Fallback to old global format
        } else {
            labels = labels[type] || defaultLabels;
        }
        
        const el1 = document.getElementById('setting-mainAgencyWorks');
        const el2 = document.getElementById('setting-mainDepartmentWorks');
        const el3 = document.getElementById('setting-focusWorksThisWeek');
        const el4 = document.getElementById('setting-digitalTransformationWorks');
        
        if (el1) el1.value = labels.mainAgencyWorks || defaultLabels.mainAgencyWorks;
        if (el2) el2.value = labels.mainDepartmentWorks || defaultLabels.mainDepartmentWorks;
        if (el3) el3.value = labels.focusWorksThisWeek || defaultLabels.focusWorksThisWeek;
        if (el4) el4.value = labels.digitalTransformationWorks || defaultLabels.digitalTransformationWorks;

        const lbl1 = document.getElementById('label-setting-mainAgencyWorks');
        const lbl2 = document.getElementById('label-setting-mainDepartmentWorks');
        const lbl3 = document.getElementById('label-setting-focusWorksThisWeek');
        
        if (lbl1) lbl1.innerText = "Trường 1 (Mặc định: I. Công tác chính của cơ quan):";
        if (lbl2) lbl2.innerText = "Trường 2 (Mặc định: II. Công tác chính của các phòng ban):";
        if (lbl3) lbl3.innerText = "Trường 3 (Mặc định: III. Công tác trọng tâm " + cycleText + "):";
    }

    applySettingsToUI(cycleType = 'WEEK') {
        let labels = (this.settings && this.settings.reportLabels) ? this.settings.reportLabels : null;
        
        let cycleText = "tuần này";
        if (cycleType === 'MONTH') cycleText = "tháng này";
        if (cycleType === 'QUARTER') cycleText = "quý này";
        if (cycleType === 'YEAR') cycleText = "năm nay";

        const defaultLabels = {
            mainAgencyWorks: "I. Công tác chính của cơ quan",
            mainDepartmentWorks: "II. Công tác chính của các phòng ban",
            focusWorksThisWeek: "III. Công tác trọng tâm " + cycleText,
            digitalTransformationWorks: "IV. Công tác chuyển đổi số"
        };
        
        if (labels) {
             if (labels.mainAgencyWorks && typeof labels.mainAgencyWorks === 'string') {
                 // old format
             } else {
                 labels = labels[cycleType] || defaultLabels;
             }
        } else {
             labels = defaultLabels;
        }
        
        // Update modal labels
        const l1 = document.getElementById('label-report-agency-works');
        if (l1) l1.innerText = labels.mainAgencyWorks + ':';
        
        const l2 = document.getElementById('label-report-dept-works');
        if (l2) l2.innerText = labels.mainDepartmentWorks + ':';
        
        const l3 = document.getElementById('label-report-focus-works');
        if (l3) l3.innerText = labels.focusWorksThisWeek + ':';
        
        const l4 = document.getElementById('label-report-digital-works');
        if (l4) l4.innerText = labels.digitalTransformationWorks + ':';
        
        const typeSelect = document.getElementById('setting-report-type');
        if (typeSelect) this.loadSettingsFormForType(typeSelect.value);

        // Update maintenance mode UI
        const maintenanceCheckbox = document.getElementById('setting-maintenance-mode');
        const maintenanceStatus = document.getElementById('maintenance-mode-status');
        if (maintenanceCheckbox && maintenanceStatus) {
            const isMaintenance = this.settings && this.settings.maintenanceMode;
            maintenanceCheckbox.checked = !!isMaintenance;
            maintenanceStatus.innerText = isMaintenance ? 'Đang bật' : 'Đang tắt';
            maintenanceStatus.style.color = isMaintenance ? 'var(--danger)' : 'var(--text-light)';
        }
    }

    async toggleMaintenanceMode(isMaintenance) {
        try {
            await window.API.settings.update({ maintenanceMode: isMaintenance });
            this.settings.maintenanceMode = isMaintenance;
            
            const maintenanceStatus = document.getElementById('maintenance-mode-status');
            if (maintenanceStatus) {
                maintenanceStatus.innerText = isMaintenance ? 'Đang bật' : 'Đang tắt';
                maintenanceStatus.style.color = isMaintenance ? 'var(--danger)' : 'var(--text-light)';
            }
            this.showToast(`Đã ${isMaintenance ? 'bật' : 'tắt'} chế độ bảo trì hệ thống`, isMaintenance ? 'warning' : 'success');
        } catch (err) {
            this.showToast('Không thể cập nhật chế độ bảo trì', 'error');
            // Revert checkbox
            const maintenanceCheckbox = document.getElementById('setting-maintenance-mode');
            if (maintenanceCheckbox) {
                maintenanceCheckbox.checked = !isMaintenance;
            }
        }
    }

    async switchSection(target) {
        document.querySelectorAll('.section').forEach(s => s.classList.add('hidden'));
        document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
        
        const section = document.getElementById(`section-${target}`);
        if (section) {
            section.classList.remove('hidden');
            section.classList.add('active');
        }

        const titles = {
            'dashboard': 'Bảng điều khiển',
            'report-dashboard': 'Thống kê Báo cáo',
            'reports': 'Danh sách Báo cáo',
            'synthesize': 'Trợ lý Tổng hợp',
            'task-dashboard': 'Thống kê Nhiệm vụ',
            'tasks': 'Danh sách Nhiệm vụ',
            'custom-fields': 'Cấu hình Trường Động',
            'report-custom-fields': 'Cấu hình Trường Động Báo Cáo',
            'all-custom-fields': 'Quản lý Trường dữ liệu',
            'task-categories': 'Quản lý Loại Nhiệm vụ',
            'drafting': 'Soạn thảo văn bản',
            'audit-logs': 'Lịch sử hệ thống',
            'settings': 'Cấu hình Nhãn dữ liệu Báo cáo',
            'task-synthesize': 'Trợ lý TH Nhiệm vụ',
            'documents': 'Quản lý Tài liệu'
        };
        document.getElementById('page-title').innerText = titles[target] || 'Quản lý';

        // Load specific data
        if (target === 'dashboard') await this.loadDashboard();
        if (target === 'report-dashboard') { await this.loadReports(); this.renderReportDashboard(); }
        if (target === 'reports') await this.loadReports();
        if (target === 'task-dashboard') { await this.loadTasks(); this.renderTaskDashboard(); }
        if (target === 'cycles') this.renderCyclesTable();
        if (target === 'departments') this.renderDepartmentsTable();
        if (target === 'directors') this.renderDirectorsTable();
        if (target === 'users') await this.loadUsers();
        if (target === 'tasks') await this.loadTasks();
        if (target === 'custom-fields') await this.loadCustomFields();
        if (target === 'report-custom-fields') await this.loadReportCustomFields();
        if (target === 'all-custom-fields') {
            try {
                const tcRes = await window.API.taskCategories.getAll();
                this.taskCategories = tcRes.data;
                this.populateTaskCategoryDropdowns();
            } catch(e) { console.error(e); }
            await this.loadCustomFields();
            await this.loadReportCustomFields();
            this.switchCustomFieldTab('task');
        }
        if (target === 'task-categories') this.renderTaskCategoriesTable();
        if (target === 'audit-logs') await this.loadAuditLogs();
        if (target === 'settings') this.renderSettings();
        if (target === 'task-synthesize') await this.renderSynthesizeTaskFilters();
        if (target === 'documents') await this.loadDocuments();
    }
    
    toggleSubmenu(submenuId, iconElement) {
        const submenu = document.getElementById(submenuId);
        if (submenu) {
            if (submenu.style.maxHeight === '0px') {
                submenu.style.maxHeight = submenu.scrollHeight + 'px';
                iconElement.classList.replace('fa-chevron-right', 'fa-chevron-down');
                setTimeout(() => { 
                    if (submenu.style.maxHeight !== '0px') submenu.style.maxHeight = 'none'; 
                }, 300);
            } else {
                submenu.style.maxHeight = submenu.scrollHeight + 'px';
                submenu.offsetHeight; // Force reflow
                submenu.style.maxHeight = '0px';
                iconElement.classList.replace('fa-chevron-down', 'fa-chevron-right');
            }
        }
    }
    
    renderSettings() {
        const labels = (this.settings && this.settings.reportLabels) ? this.settings.reportLabels : {
            mainAgencyWorks: "I. Công tác chính của cơ quan",
            mainDepartmentWorks: "II. Công tác chính của các phòng ban",
            focusWorksThisWeek: "III. Công tác trọng tâm tuần này",
            digitalTransformationWorks: "IV. Công tác chuyển đổi số"
        };
        
        document.getElementById('setting-mainAgencyWorks').value = labels.mainAgencyWorks;
        document.getElementById('setting-mainDepartmentWorks').value = labels.mainDepartmentWorks;
        document.getElementById('setting-focusWorksThisWeek').value = labels.focusWorksThisWeek;
        document.getElementById('setting-digitalTransformationWorks').value = labels.digitalTransformationWorks;
        
        this.loadAutoBackups();
    }

    async loadAutoBackups() {
        try {
            const token = localStorage.getItem('token');
            const res = await fetch('/api/settings/auto-backups', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('Failed to fetch');
            const backups = await res.json();
            
            const tbody = document.getElementById('auto-backups-tbody');
            if (tbody) {
                if (backups.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="5" style="text-align: center;">Chưa có bản sao lưu nào</td></tr>';
                } else {
                    tbody.innerHTML = backups.map(b => {
                        const date = new Date(b.createdAt).toLocaleString('vi-VN');
                        const size = (b.size / (1024 * 1024)).toFixed(2) + ' MB';
                        return `
                            <tr>
                                <td>${b.name}</td>
                                <td><span class="badge ${b.type === 'Tự động' ? 'badge-primary' : 'badge-warning'}">${b.type}</span></td>
                                <td>${date}</td>
                                <td>${size}</td>
                                <td style="display: flex; gap: 5px; justify-content: center;">
                                    <button class="btn-primary btn-sm" onclick="window.app.downloadAutoBackup('${b.name}')">
                                        <i class="fas fa-download"></i> Tải về
                                    </button>
                                    <button class="btn-danger btn-sm" onclick="window.app.deleteBackup('${b.name}')">
                                        <i class="fas fa-trash"></i> Xóa
                                    </button>
                                </td>
                            </tr>
                        `;
                    }).join('');
                }
            }
        } catch (e) {
            console.error('Lỗi khi tải lịch sử sao lưu:', e);
        }
    }

    downloadAutoBackup(filename) {
        const token = localStorage.getItem('token');
        const url = `/api/settings/auto-backups/download/${filename}?token=${token}`;
        
        // Since we are using fetch for other downloads, we can do the same to pass the Bearer token in headers
        // instead of using query string, which is more secure.
        fetch(`/api/settings/auto-backups/download/${filename}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        })
        .then(res => {
            if (!res.ok) throw new Error('Download failed');
            return res.blob();
        })
        .then(blob => {
            const blobUrl = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(blobUrl);
            this.showToast('Tải bản sao lưu thành công', 'success');
        })
        .catch(err => {
            console.error(err);
            this.showToast('Không thể tải file sao lưu', 'error');
        });
    }

    async deleteBackup(filename) {
        if (!confirm(`Bạn có chắc chắn muốn xóa bản sao lưu ${filename}? Hành động này không thể hoàn tác.`)) return;
        
        try {
            const token = localStorage.getItem('token');
            const res = await fetch(`/api/settings/auto-backups/${filename}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            
            if (!res.ok) {
                const data = await res.json();
                throw new Error(data.detail || 'Không thể xóa bản sao lưu');
            }
            
            this.showToast('Đã xóa bản sao lưu thành công', 'success');
            this.loadAutoBackups();
        } catch (error) {
            console.error(error);
            this.showToast(error.message, 'error');
        }
    }

    async loadDashboard() {
        try {
            const dashboardCycleFilter = document.getElementById('dashboard-cycle-filter');
            const cycleId = dashboardCycleFilter ? dashboardCycleFilter.value : '';
            const res = await window.API.dashboard.getStats(cycleId);
            const data = res.data;
            document.getElementById('stat-total-depts').innerText = data.totalDepartments;
            document.getElementById('stat-submitted').innerText = data.submittedReports;
            document.getElementById('stat-approved').innerText = data.approvedReports;
            document.getElementById('stat-rejected').innerText = data.rejectedReports;
            document.getElementById('current-cycle-name').innerText = data.activeCycle;
            
            // Draw Chart.js chart
            const canvas = document.getElementById('dashboardChart');
            if (window.myChart) {
                window.myChart.destroy();
            }
            window.myChart = new Chart(canvas, {
                type: 'bar',
                data: {
                    labels: ['Đã gửi', 'Đã duyệt', 'Trả lại'],
                    datasets: [{
                        label: 'Số lượng',
                        data: [data.submittedReports, data.approvedReports, data.rejectedReports],
                        backgroundColor: [
                            'rgba(54, 162, 235, 0.7)',
                            'rgba(75, 192, 192, 0.7)',
                            'rgba(255, 99, 132, 0.7)'
                        ],
                        borderColor: [
                            'rgba(54, 162, 235, 1)',
                            'rgba(75, 192, 192, 1)',
                            'rgba(255, 99, 132, 1)'
                        ],
                        borderWidth: 1,
                        borderRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        y: {
                            beginAtZero: true,
                            ticks: { stepSize: 1 }
                        }
                    },
                    plugins: {
                        legend: { display: false }
                    }
                }
            });
            
            // Render Task Charts
            if (data.tasksStats) {
                // 1. Task by Dept Chart (Stacked Bar)
                const taskDeptCanvas = document.getElementById('taskDeptChart');
                if (taskDeptCanvas) {
                    if (window.taskDeptChartInstance) window.taskDeptChartInstance.destroy();
                    const depts = data.tasksStats.byDepartment;
                    window.taskDeptChartInstance = new Chart(taskDeptCanvas, {
                        type: 'bar',
                        data: {
                            labels: depts.map(d => d.name),
                            datasets: [
                                { label: 'Đang thực hiện - Trong hạn', data: depts.map(d => d.s1), backgroundColor: 'rgba(108, 117, 125, 0.7)' },
                                { label: 'Đang thực hiện - Trễ hạn', data: depts.map(d => d.s2), backgroundColor: 'rgba(23, 162, 184, 0.7)' },
                                { label: 'Hoàn thành - Đúng hạn', data: depts.map(d => d.s3), backgroundColor: 'rgba(40, 167, 69, 0.7)' },
                                { label: 'Hoàn thành - Trễ hạn', data: depts.map(d => d.s4), backgroundColor: 'rgba(220, 53, 69, 0.7)' }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            scales: {
                                x: { stacked: true },
                                y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } }
                            }
                        }
                    });
                }
                
                // 2. Task by Category (Doughnut)
                const taskCatCanvas = document.getElementById('taskCategoryChart');
                if (taskCatCanvas) {
                    if (window.taskCatChartInstance) window.taskCatChartInstance.destroy();
                    const cats = data.tasksStats.byCategory;
                    window.taskCatChartInstance = new Chart(taskCatCanvas, {
                        type: 'doughnut',
                        data: {
                            labels: cats.map(c => c.name),
                            datasets: [{
                                data: cats.map(c => c.count),
                                backgroundColor: [
                                    'rgba(54, 162, 235, 0.7)',
                                    'rgba(255, 206, 86, 0.7)',
                                    'rgba(75, 192, 192, 0.7)',
                                    'rgba(153, 102, 255, 0.7)',
                                    'rgba(255, 159, 64, 0.7)'
                                ]
                            }]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            plugins: {
                                legend: { position: 'right' }
                            }
                        }
                    });
                }

                // 3. Task by Month (Line)
                const taskMonthCanvas = document.getElementById('taskMonthChart');
                if (taskMonthCanvas) {
                    if (window.taskMonthChartInstance) window.taskMonthChartInstance.destroy();
                    const months = Object.keys(data.tasksStats.byMonth);
                    const monthData = Object.values(data.tasksStats.byMonth);
                    
                    window.taskMonthChartInstance = new Chart(taskMonthCanvas, {
                        type: 'line',
                        data: {
                            labels: months.map(m => {
                                const parts = m.split('-');
                                return parts.length === 2 ? `Tháng ${parts[1]}/${parts[0]}` : m;
                            }),
                            datasets: [
                                {
                                    label: 'Tổng số nhiệm vụ',
                                    data: monthData.map(m => m.total),
                                    borderColor: 'rgba(54, 162, 235, 1)',
                                    backgroundColor: 'rgba(54, 162, 235, 0.2)',
                                    fill: true,
                                    tension: 0.3
                                },
                                {
                                    label: 'Đã hoàn thành',
                                    data: monthData.map(m => m.completed),
                                    borderColor: 'rgba(40, 167, 69, 1)',
                                    backgroundColor: 'rgba(40, 167, 69, 0.2)',
                                    fill: true,
                                    tension: 0.3
                                }
                            ]
                        },
                        options: {
                            responsive: true,
                            maintainAspectRatio: false,
                            scales: {
                                y: { beginAtZero: true, ticks: { stepSize: 1 } }
                            }
                        }
                    });
                }
            }
                
        } catch (e) {
            console.error(e);
        }
    }

    async loadReports() {
        try {
            const res = await window.API.reports.getAll();
            this.reports = res.data;
            this.renderReportsTable();
        } catch (e) {
            console.error(e);
        }
    }

    renderReportsTable() {
        const tbody = document.getElementById('reports-tbody');
        tbody.innerHTML = '';
        
        const filterCycle = document.getElementById('filter-cycle') ? document.getElementById('filter-cycle').value : '';
        const filterDept = document.getElementById('filter-dept') ? document.getElementById('filter-dept').value : '';
        const statsContainer = document.getElementById('report-submission-stats');

        let displayList = [];
        let submittedDepts = [];
        let notSubmittedDepts = [];

        if (this.user.role === 'ADMIN' && filterCycle) {
            if (statsContainer) statsContainer.style.display = 'block';
            const deptsToCheck = filterDept ? this.departments.filter(d => d.id === filterDept) : this.departments;
            
            deptsToCheck.forEach(dept => {
                const report = this.reports.find(r => r.cycleId === filterCycle && r.departmentId === dept.id);
                if (report) {
                    displayList.push(report);
                    submittedDepts.push(dept);
                } else {
                    displayList.push({
                        isNotSubmitted: true,
                        cycleId: filterCycle,
                        departmentId: dept.id,
                        status: 'NOT_SUBMITTED'
                    });
                    notSubmittedDepts.push(dept);
                }
            });

            if (statsContainer) {
                statsContainer.innerHTML = `
                    <h3 style="margin-bottom: 15px; font-size: 1.1rem; color: var(--primary); padding: 15px 15px 0 15px;"><i class="fas fa-chart-pie"></i> Thống kê nộp báo cáo (Chu kỳ đã chọn)</h3>
                    <div style="display: flex; gap: 20px; flex-wrap: wrap; padding: 0 15px 15px 15px;">
                        <div style="flex: 1; min-width: 250px; background: rgba(40, 167, 69, 0.05); border: 1px solid rgba(40, 167, 69, 0.2); padding: 15px; border-radius: 8px;">
                            <h4 style="color: var(--success); margin-bottom: 10px; font-size: 1rem;"><i class="fas fa-check-circle"></i> Đã nộp (${submittedDepts.length})</h4>
                            <ul style="list-style: none; padding: 0; margin: 0; max-height: 150px; overflow-y: auto;">
                                ${submittedDepts.length > 0 ? submittedDepts.map(d => `<li style="padding: 6px 0; border-bottom: 1px dashed rgba(0,0,0,0.1); font-size: 0.9em;"><i class="fas fa-building" style="color: #6c757d; margin-right: 5px;"></i> ${d.name}</li>`).join('') : '<li style="font-size: 0.9em; color: #6c757d; font-style: italic;">Chưa có phòng nào nộp</li>'}
                            </ul>
                        </div>
                        <div style="flex: 1; min-width: 250px; background: rgba(220, 53, 69, 0.05); border: 1px solid rgba(220, 53, 69, 0.2); padding: 15px; border-radius: 8px;">
                            <h4 style="color: var(--danger); margin-bottom: 10px; font-size: 1rem;"><i class="fas fa-times-circle"></i> Chưa nộp (${notSubmittedDepts.length})</h4>
                            <ul style="list-style: none; padding: 0; margin: 0; max-height: 150px; overflow-y: auto;">
                                ${notSubmittedDepts.length > 0 ? notSubmittedDepts.map(d => `<li style="padding: 6px 0; border-bottom: 1px dashed rgba(0,0,0,0.1); font-size: 0.9em;"><i class="fas fa-building" style="color: #6c757d; margin-right: 5px;"></i> ${d.name}</li>`).join('') : '<li style="font-size: 0.9em; color: #6c757d; font-style: italic;">Tất cả đã nộp</li>'}
                            </ul>
                        </div>
                    </div>
                `;
            }

        } else if (this.user.role === 'LEADER') {
            if (statsContainer) statsContainer.style.display = 'none';
            // LEADER sees all cycles, showing 'Chưa Nộp' for ones they haven't submitted
            let cyclesToDisplay = this.cycles.filter(c => {
                if (filterCycle && c.id !== filterCycle) return false;
                return true;
            });

            cyclesToDisplay.forEach(cycle => {
                const report = this.reports.find(r => r.cycleId === cycle.id);
                if (report) {
                    displayList.push(report);
                } else {
                    displayList.push({
                        isNotSubmitted: true,
                        cycleId: cycle.id,
                        status: 'NOT_SUBMITTED'
                    });
                }
            });
        } else {
            if (statsContainer) statsContainer.style.display = 'none';
            displayList = this.reports.filter(r => {
                if (filterCycle && r.cycleId !== filterCycle) return false;
                if (filterDept && r.departmentId !== filterDept) return false;
                return true;
            });
        }
        
        displayList.forEach(r => {
            const cycle = this.cycles.find(c => c.id === r.cycleId);
            const dept = r.departmentId ? this.departments.find(d => d.id === r.departmentId) : null;
            
            const tr = document.createElement('tr');
            let deptHtml = this.user.role === 'ADMIN' ? `<td class="admin-only-col font-bold">${dept ? dept.name : ''}</td>` : '';
            
            if (r.isNotSubmitted) {
                let actions = '<span style="color: #999;">-</span>';
                if (this.user.role === 'LEADER') {
                    actions = `<button class="btn-primary btn-sm" onclick="window.app.openReportModal(null, '${cycle.id}')"><i class="fas fa-plus"></i> Tạo</button>`;
                }
                tr.innerHTML = `
                    <td>${cycle ? cycle.name : ''}</td>
                    ${deptHtml}
                    <td><span class="status-badge" style="background-color: #6c757d; color: white;">Chưa Nộp Báo Cáo</span></td>
                    <td style="color: #999;">-</td>
                    <td>${actions}</td>
                `;
            } else {
                const statusLabels = {
                    'DRAFT': 'Bản Nháp',
                    'PENDING': 'Chờ Duyệt',
                    'APPROVED': 'Đã Duyệt',
                    'REJECTED': 'Trả Lại'
                };

                tr.innerHTML = `
                    <td>${cycle ? cycle.name : ''}</td>
                    ${deptHtml}
                    <td><span class="status-badge status-${r.status}">${statusLabels[r.status]}</span> ${r.attachmentUrl ? '<i class="fas fa-paperclip text-info" title="Có tệp đính kèm"></i>' : ''}</td>
                    <td>${(() => { 
                        const dt = new Date(r.updatedAt); 
                        const dateStr = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
                        const timeStr = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
                        return `<b>${timeStr}</b> ${dateStr}`; 
                    })()}</td>
                    <td>
                        <button class="btn-info btn-sm" onclick="window.app.viewReport('${r.id}')">
                            ${(this.user.role === 'LEADER' && (r.status === 'DRAFT' || r.status === 'REJECTED')) || (this.user.role === 'ADMIN' && (r.status === 'PENDING' || r.status === 'APPROVED')) ? '<i class="fas fa-edit"></i> ' + (r.status === 'APPROVED' ? 'Điều chỉnh' : 'Xử lý') : '<i class="fas fa-eye"></i> Xem'}
                        </button>
                        ${(this.user.role === 'LEADER' && (r.status === 'DRAFT' || r.status === 'REJECTED')) || this.user.role === 'ADMIN' ? `<button class="btn-danger btn-sm mt-20" style="margin-top:0; margin-left:5px" onclick="window.app.deleteReport('${r.id}')"><i class="fas fa-trash"></i> Xóa</button>` : ''}
                    </td>
                `;
            }
            tbody.appendChild(tr);
        });
    }

    renderReportDashboard() {
        const filterCycle = document.getElementById('filter-cycle-dashboard') ? document.getElementById('filter-cycle-dashboard').value : '';
        const filterDept = document.getElementById('filter-dept-dashboard') ? document.getElementById('filter-dept-dashboard').value : '';
        
        const filteredReports = this.reports.filter(r => {
            if (filterCycle && r.cycleId !== filterCycle) return false;
            if (filterDept && r.departmentId !== filterDept) return false;
            return true;
        });

        this.drawReportsChart(filteredReports);
    }

    drawReportsChart(filteredReports) {
        const canvas = document.getElementById('reportsChart');
        if (!canvas) return;
        
        let draft = 0, pending = 0, approved = 0, rejected = 0;
        filteredReports.forEach(r => {
            if (r.status === 'DRAFT') draft++;
            else if (r.status === 'PENDING') pending++;
            else if (r.status === 'APPROVED') approved++;
            else if (r.status === 'REJECTED') rejected++;
        });

        if (window.reportsChartInstance) {
            window.reportsChartInstance.destroy();
        }

        window.reportsChartInstance = new Chart(canvas, {
            type: 'pie',
            data: {
                labels: ['Bản nháp', 'Chờ duyệt', 'Đã duyệt', 'Bị trả lại'],
                datasets: [{
                    data: [draft, pending, approved, rejected],
                    backgroundColor: [
                        'rgba(201, 203, 207, 0.7)',
                        'rgba(255, 205, 86, 0.7)',
                        'rgba(75, 192, 192, 0.7)',
                        'rgba(255, 99, 132, 0.7)'
                    ],
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'right' },
                    title: { display: true, text: 'Thống kê trạng thái Báo cáo' }
                }
            }
        });
    }

    async executeSynthesize() {
        const cycleId = document.getElementById('synthesize-cycle-select').value;
        if (!cycleId) {
            this.showToast('Vui lòng chọn một chu kỳ cụ thể để tổng hợp', 'error');
            return;
        }

        const loading = document.getElementById('synthesize-loading');
        const resultContainer = document.getElementById('synthesize-result-container');
        const resultContent = document.getElementById('synthesize-result');
        
        loading.style.display = 'block';
        resultContainer.style.display = 'none';

        try {
            const token = localStorage.getItem('token');
            const res = await fetch(`/api/reports/synthesize/${cycleId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('API Error');
            const data = await res.json();
            
            resultContent.innerHTML = data.html;
            
            loading.style.display = 'none';
            resultContainer.style.display = 'block';
        } catch (e) {
            loading.style.display = 'none';
            resultContent.innerHTML = '<p style="color: red; text-align: center;">Đã xảy ra lỗi khi tổng hợp báo cáo. Vui lòng thử lại.</p>';
            resultContainer.style.display = 'block';
            console.error(e);
        }
    }

    copySynthesizeResult() {
        const content = document.getElementById('synthesize-result');
        if (!content) return;
        
        // Select all text in the container
        const range = document.createRange();
        range.selectNode(content);
        window.getSelection().removeAllRanges(); 
        window.getSelection().addRange(range); 
        
        try {
            // Copy to clipboard maintaining HTML format (so pasting to Word works nicely)
            document.execCommand('copy');
            this.showToast('Đã copy nội dung Báo cáo thành công! Bạn có thể dán (Paste) vào Word.', 'success');
        } catch(err) {
            this.showToast('Lỗi khi copy nội dung', 'error');
        }
        
        // Remove selection
        window.getSelection().removeAllRanges();
    }

    async renderSynthesizeTaskFilters() {
        if (!this.departments || this.departments.length === 0) await this.fetchData('departments', 'departments');
        if (!this.taskCategories || this.taskCategories.length === 0) await this.fetchData('taskCategories', 'task-categories');
        
        const deptDropdown = document.getElementById('synthesize-dept-dropdown');
        const catDropdown = document.getElementById('synthesize-cat-dropdown');
        
        deptDropdown.innerHTML = `
            <label class="multi-select-item" style="border-bottom: 1px solid #eee; font-weight: bold; background: #f8f9fa;">
                <input type="checkbox" onchange="const cbs = document.querySelectorAll('.dept-checkbox'); cbs.forEach(cb => cb.checked = this.checked);">
                Tất cả Phòng ban
            </label>
        `;
        this.departments.forEach(d => {
            const item = document.createElement('label');
            item.className = 'multi-select-item';
            item.innerHTML = `<input type="checkbox" value="${d.id}" class="dept-checkbox" onchange="const allCb = this.closest('.multi-select-dropdown').querySelector('input[type=checkbox]'); const allChecked = Array.from(document.querySelectorAll('.dept-checkbox')).every(cb => cb.checked); allCb.checked = allChecked;"> ${d.name}`;
            deptDropdown.appendChild(item);
        });

        catDropdown.innerHTML = `
            <label class="multi-select-item" style="border-bottom: 1px solid #eee; font-weight: bold; background: #f8f9fa;">
                <input type="checkbox" onchange="const cbs = document.querySelectorAll('.cat-checkbox'); cbs.forEach(cb => cb.checked = this.checked);">
                Tất cả Loại nhiệm vụ
            </label>
        `;
        this.taskCategories.forEach(c => {
            const item = document.createElement('label');
            item.className = 'multi-select-item';
            item.innerHTML = `<input type="checkbox" value="${c.id}" class="cat-checkbox" onchange="const allCb = this.closest('.multi-select-dropdown').querySelector('input[type=checkbox]'); const allChecked = Array.from(document.querySelectorAll('.cat-checkbox')).every(cb => cb.checked); allCb.checked = allChecked;"> ${c.name}`;
            catDropdown.appendChild(item);
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!e.target.closest('#synthesize-dept-container')) {
                document.getElementById('synthesize-dept-dropdown').classList.remove('show');
            }
            if (!e.target.closest('#synthesize-cat-container')) {
                document.getElementById('synthesize-cat-dropdown').classList.remove('show');
            }
        });
    }

    async executeTaskSynthesize(format) {
        const month = document.getElementById('synthesize-task-month').value;
        const week = document.getElementById('synthesize-task-week').value;
        let startDate = document.getElementById('synthesize-task-start-date').value;
        let endDate = document.getElementById('synthesize-task-end-date').value;

        // Cho phép không chọn thời gian để lọc "Tất cả thời gian"
        // (Đã loại bỏ validation bắt buộc chọn thời gian ở đây)

        if (week) {
            const [year, weekStr] = week.split('-W');
            const y = parseInt(year);
            const w = parseInt(weekStr);
            const jan4 = new Date(y, 0, 4);
            const targetThursday = new Date(jan4.getTime() + (w - 1) * 7 * 24 * 60 * 60 * 1000);
            const startOfWeek = new Date(targetThursday);
            startOfWeek.setDate(targetThursday.getDate() - ((targetThursday.getDay() + 6) % 7));
            const endOfWeek = new Date(startOfWeek);
            endOfWeek.setDate(startOfWeek.getDate() + 6);
            
            const pad = n => String(n).padStart(2, '0');
            startDate = `${startOfWeek.getFullYear()}-${pad(startOfWeek.getMonth()+1)}-${pad(startOfWeek.getDate())}`;
            endDate = `${endOfWeek.getFullYear()}-${pad(endOfWeek.getMonth()+1)}-${pad(endOfWeek.getDate())}`;
        }

        const loading = document.getElementById('synthesize-task-loading');
        const resultContainer = document.getElementById('synthesize-task-result-container');
        const resultContent = document.getElementById('synthesize-task-result');
        
        loading.style.display = 'block';
        resultContainer.style.display = 'none';

        try {
            const token = localStorage.getItem('token');
            let query = '';
            if (startDate && endDate) {
                query = `?startDate=${startDate}&endDate=${endDate}`;
            } else if (month) {
                query = `?month=${month}`;
            }

            const checkedDepts = Array.from(document.querySelectorAll('.dept-checkbox:checked')).map(cb => cb.value);
            if (checkedDepts.length > 0) {
                query += (query ? '&' : '?') + 'departments=' + checkedDepts.join(',');
            }
            
            const checkedCats = Array.from(document.querySelectorAll('.cat-checkbox:checked')).map(cb => cb.value);
            if (checkedCats.length > 0) {
                query += (query ? '&' : '?') + 'categories=' + checkedCats.join(',');
            }
            if (format) {
                query += (query ? '&' : '?') + 'format=' + format;
            }

            const res = await fetch(`/api/tasks/synthesize${query}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!res.ok) throw new Error('API Error');
            const data = await res.json();
            
            resultContent.innerHTML = data.html;
            
            loading.style.display = 'none';
            resultContainer.style.display = 'block';
        } catch (e) {
            loading.style.display = 'none';
            resultContent.innerHTML = '<p style="color: red; text-align: center;">Đã xảy ra lỗi khi tổng hợp nhiệm vụ. Vui lòng thử lại.</p>';
            resultContainer.style.display = 'block';
            console.error(e);
        }
    }

    copyTaskSynthesizeResult() {
        const content = document.getElementById('synthesize-task-result');
        if (!content) return;
        
        const range = document.createRange();
        range.selectNode(content);
        window.getSelection().removeAllRanges(); 
        window.getSelection().addRange(range); 
        
        try {
            document.execCommand('copy');
            this.showToast('Đã copy nội dung Tổng hợp Nhiệm vụ thành công!', 'success');
        } catch(err) {
            this.showToast('Lỗi khi copy nội dung', 'error');
        }
        
        window.getSelection().removeAllRanges();
    }

    exportHtmlToWord(elementId, filename = 'document') {
        const contentElement = document.getElementById(elementId);
        if (!contentElement) return;
        
        // Original HTML (we keep the inline styles because Word needs them for table formatting)
        let html = contentElement.innerHTML;
        
        // Convert landscape section break placeholders into MS Word section breaks
        html = html.replace(/<div class="landscape-section-break"><\/div>/g, "</div><br clear=all style='page-break-before:always; mso-break-type:section-break'><div class='Section2'>");
        
        const style = `
            <style>
                @page Section1 {
                    size: 21cm 29.7cm;  /* A4 Portrait */
                    margin: 2cm 2cm 2cm 3cm; /* Top, Right, Bottom, Left - NĐ 30 */
                    mso-page-orientation: portrait;
                    mso-header-margin: 1.27cm;
                    mso-footer-margin: 1.27cm;
                    mso-paper-source: 0;
                }
                div.Section1 { page: Section1; }
                
                @page Section2 {
                    size: 29.7cm 21cm;  /* A4 Landscape */
                    margin: 2cm 2cm 2cm 3cm;
                    mso-page-orientation: landscape;
                    mso-header-margin: 1.27cm;
                    mso-footer-margin: 1.27cm;
                    mso-paper-source: 0;
                }
                div.Section2 { page: Section2; }
                
                body { 
                    font-family: 'Times New Roman', serif; 
                    font-size: 14pt; 
                    line-height: 1.5; 
                    text-align: justify;
                }
                h2 { font-size: 14pt; font-weight: bold; text-align: center; margin-top: 12pt; margin-bottom: 12pt; }
                h3 { font-size: 14pt; font-weight: bold; font-style: italic; margin-top: 6pt; margin-bottom: 6pt; text-align: center; }
                h4 { font-size: 14pt; font-weight: bold; margin-top: 6pt; margin-bottom: 6pt; text-align: left; }
                p, div { text-align: justify; line-height: 1.5; margin-top: 6pt; margin-bottom: 0pt; }
                ul { margin-top: 6pt; margin-bottom: 0pt; }
                li { text-align: justify; line-height: 1.5; margin-bottom: 6pt; }
            </style>
        `;

        const header = "<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><title>Export HTML To Doc</title>" + style + "</head><body><div class='Section1'>";
        const footer = "</div></body></html>";
        const sourceHTML = header + html + footer;
        
        const source = 'data:application/vnd.ms-word;charset=utf-8,' + encodeURIComponent(sourceHTML);
        const fileDownload = document.createElement("a");
        document.body.appendChild(fileDownload);
        fileDownload.href = source;
        fileDownload.download = filename + '.doc';
        fileDownload.click();
        document.body.removeChild(fileDownload);
        
        this.showToast('Đã xuất file Word thành công!', 'success');
    }

    openReportModal(reportId = null, defaultCycleId = null) {
        const modal = document.getElementById('report-modal');
        const isEditing = reportId !== null;
        let report = isEditing ? this.reports.find(r => r.id === reportId) : null;
        
        document.getElementById('report-id').value = isEditing ? report.id : '';
        document.getElementById('report-agency-works').value = isEditing && report.mainAgencyWorks ? report.mainAgencyWorks : '';
        document.getElementById('report-dept-works').value = isEditing && report.mainDepartmentWorks ? report.mainDepartmentWorks : '';
        document.getElementById('report-focus-works').value = isEditing && report.focusWorksThisWeek ? report.focusWorksThisWeek : '';
        document.getElementById('report-digital-works').value = isEditing && report.digitalTransformationWorks ? report.digitalTransformationWorks : '';
        document.getElementById('report-attachment').value = '';
        
        const attachmentSection = document.getElementById('current-attachment');
        if (isEditing && report.attachmentUrl) {
            attachmentSection.classList.remove('hidden');
            document.getElementById('attachment-link').href = report.attachmentUrl;
            document.getElementById('attachment-link').innerText = report.attachmentName || 'Xem tệp đính kèm';
        } else {
            attachmentSection.classList.add('hidden');
        }
        
        // Handle fields based on role and status
        const isLeader = this.user.role === 'LEADER';
        const isAdmin = this.user.role === 'ADMIN';
        const canLeaderEdit = isLeader && (!isEditing || ['DRAFT', 'REJECTED'].includes(report.status));
        const canAdminUpdate = isAdmin && isEditing && report.status === 'APPROVED';
        const canEdit = canLeaderEdit || canAdminUpdate;
        const canReview = isAdmin && isEditing && report.status === 'PENDING';

        document.getElementById('report-agency-works').disabled = !canEdit;
        document.getElementById('report-dept-works').disabled = !canEdit;
        document.getElementById('report-focus-works').disabled = !canEdit;
        document.getElementById('report-digital-works').disabled = !canEdit;
        document.getElementById('report-attachment').disabled = !canEdit;
        document.getElementById('report-cycle').disabled = isEditing;
        
        if (isEditing && report.cycleId) {
            document.getElementById('report-cycle').value = report.cycleId;
        } else if (!isEditing) {
            document.getElementById('report-cycle').value = defaultCycleId || '';
        }

        // Render dynamic custom fields
        const cycleId = document.getElementById('report-cycle').value;
        this.renderReportDynamicFields(cycleId, isEditing ? report : null, canEdit);
        
        // Add event listener to cycle dropdown to re-render fields when changed
        const cycleSelect = document.getElementById('report-cycle');
        cycleSelect.onchange = (e) => {
            this.renderReportDynamicFields(e.target.value, isEditing ? report : null, canEdit);
        };

        // Action buttons visibility
        const btnSaveDraft = document.getElementById('btn-save-draft');
        const btnSubmit = document.getElementById('btn-submit-report');
        const btnApprove = document.getElementById('btn-approve-report');
        const btnReject = document.getElementById('btn-reject-report');

        if (canLeaderEdit) {
            btnSaveDraft.classList.remove('hidden');
            btnSubmit.classList.remove('hidden');
            btnSaveDraft.style.display = 'inline-flex';
            btnSubmit.style.display = 'inline-flex';
        } else {
            btnSaveDraft.classList.add('hidden');
            btnSubmit.classList.add('hidden');
            btnSaveDraft.style.display = 'none';
            btnSubmit.style.display = 'none';
        }

        const btnUpdate = document.getElementById('btn-update-report');
        if (btnUpdate) {
            if (canAdminUpdate) {
                btnUpdate.classList.remove('hidden');
                btnUpdate.style.display = 'inline-flex';
            } else {
                btnUpdate.classList.add('hidden');
                btnUpdate.style.display = 'none';
            }
        }

        if (canReview) {
            btnApprove.classList.remove('hidden');
            btnReject.classList.remove('hidden');
            btnApprove.style.display = 'inline-flex';
            btnReject.style.display = 'inline-flex';
        } else {
            btnApprove.classList.add('hidden');
            btnReject.classList.add('hidden');
            btnApprove.style.display = 'none';
            btnReject.style.display = 'none';
        }

        // Feedback section
        const fbSection = document.getElementById('feedback-section');
        const fbTextarea = document.getElementById('report-feedback');
        if ((isEditing && report.feedback) || canReview) {
            fbSection.classList.remove('hidden');
            fbTextarea.value = report ? report.feedback : '';
            fbTextarea.disabled = !canReview;
        } else {
            fbSection.classList.add('hidden');
        }

        document.getElementById('report-modal-title').innerText = isEditing ? (canReview ? 'Duyệt Báo Cáo' : 'Chi tiết Báo Cáo') : 'Tạo Báo Cáo Mới';
        modal.classList.add('active');
    }

    viewReport(id) {
        this.openReportModal(id);
    }

    renderReportDynamicFields(cycleId, report, canEdit) {
        const container = document.getElementById('report-custom-fields-container');
        if (!container) return;
        container.innerHTML = '';
        
        if (!cycleId) return;
        
        const cycle = this.cycles.find(c => c.id === cycleId);
        if (!cycle) return;
        
        let cycleType = cycle.type;
        if (cycleType === 'Báo cáo tuần' || cycleType.toLowerCase() === 'tuần') cycleType = 'WEEK';
        if (cycleType === 'Báo cáo tháng' || cycleType.toLowerCase() === 'tháng') cycleType = 'MONTH';
        
        this.applySettingsToUI(cycleType);
        
        const fields = (this.reportCustomFields || [])
            .filter(f => f.reportType === cycleType)
            .sort((a, b) => a.displayOrder - b.displayOrder);
            
        if (fields.length === 0) return;
        
        const wrapper = document.createElement('div');
        wrapper.className = 'custom-fields-wrapper mt-20';
        wrapper.innerHTML = '';
        
        fields.forEach(f => {
            const formGroup = document.createElement('div');
            formGroup.className = 'form-group';
            
            const label = document.createElement('label');
            label.innerText = f.fieldLabel + ':';
            if (f.isRequired) {
                label.innerHTML += ' <span style="color:red">*</span>';
            }
            formGroup.appendChild(label);
            
            let value = '';
            if (report && report.custom_attributes && report.custom_attributes[f.fieldKey] !== undefined) {
                value = report.custom_attributes[f.fieldKey];
            }
            
            let input;
            if (f.fieldType === 'text') {
                input = document.createElement('textarea');
                input.rows = 2;
                input.className = 'form-control report-dynamic-field';
                input.placeholder = 'Nhập ' + f.fieldLabel.toLowerCase() + '...';
            } else {
                input = document.createElement('input');
                input.type = f.fieldType === 'number' ? 'number' : 'date';
                input.className = 'form-control report-dynamic-field';
            }
            
            input.dataset.key = f.fieldKey;
            if (f.isRequired) input.required = true;
            input.disabled = !canEdit;
            input.value = value;
            
            formGroup.appendChild(input);
            wrapper.appendChild(formGroup);
        });
        
        container.appendChild(wrapper);
    }

    async saveReport(status) {
        const id = document.getElementById('report-id').value;
        const formData = new FormData();
        formData.append('cycleId', document.getElementById('report-cycle').value);
        formData.append('mainAgencyWorks', document.getElementById('report-agency-works').value);
        formData.append('mainDepartmentWorks', document.getElementById('report-dept-works').value);
        formData.append('focusWorksThisWeek', document.getElementById('report-focus-works').value);
        formData.append('digitalTransformationWorks', document.getElementById('report-digital-works').value);
        formData.append('status', status);
        
        // Collect custom attributes
        const customAttributes = {};
        document.querySelectorAll('.report-dynamic-field').forEach(input => {
            customAttributes[input.dataset.key] = input.value;
        });
        formData.append('custom_attributes', JSON.stringify(customAttributes));
        
        const fileInput = document.getElementById('report-attachment');
        if (fileInput.files.length > 0) {
            formData.append('attachment', fileInput.files[0]);
        }

        try {
            if (id) {
                await window.API.reports.update(id, formData);
            } else {
                await window.API.reports.create(formData);
            }
            this.showToast(status === 'DRAFT' ? 'Đã lưu nháp' : 'Đã gửi báo cáo');
            document.getElementById('report-modal').classList.remove('active');
            await this.loadReports();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async reviewReport(status) {
        const id = document.getElementById('report-id').value;
        const feedback = document.getElementById('report-feedback').value;

        if (status === 'REJECTED' && !feedback.trim()) {
            this.showToast('Vui lòng nhập lý do trả lại', 'error');
            return;
        }

        try {
            await window.API.reports.approve(id, status, feedback);
            this.showToast(status === 'APPROVED' ? 'Đã phê duyệt báo cáo' : 'Đã trả lại báo cáo');
            document.getElementById('report-modal').classList.remove('active');
            await this.loadReports();
            await this.loadDashboard();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async deleteReport(id) {
        if (!confirm('Bạn có chắc chắn muốn xóa báo cáo này không? Hành động này không thể hoàn tác.')) return;
        
        try {
            await window.API.reports.delete(id);
            this.showToast('Đã xóa báo cáo thành công');
            await this.loadReports();
            if (this.user.role === 'ADMIN') {
                this.loadUsers();
            }
            
            this.populateTaskCategoryDropdowns();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra khi xóa', 'error');
        }
    }

    renderCyclesTable() {
        const tbody = document.getElementById('cycles-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        let filteredCycles = this.cycles;
        
        const filterName = document.getElementById('filter-cycle-name') ? document.getElementById('filter-cycle-name').value.toLowerCase() : '';
        const filterType = document.getElementById('filter-cycle-type') ? document.getElementById('filter-cycle-type').value : '';
        const filterStatus = document.getElementById('filter-cycle-status') ? document.getElementById('filter-cycle-status').value : '';
        
        if (filterName) {
            filteredCycles = filteredCycles.filter(c => c.name.toLowerCase().includes(filterName));
        }
        if (filterType) {
            filteredCycles = filteredCycles.filter(c => {
                let displayType = c.type;
                if (c.type === 'WEEK' || c.type.toLowerCase() === 'tuần') displayType = 'Báo cáo tuần';
                if (c.type === 'MONTH' || c.type.toLowerCase() === 'tháng') displayType = 'Báo cáo tháng';
                return displayType === filterType;
            });
        }
        if (filterStatus) {
            const isActive = filterStatus === 'active';
            filteredCycles = filteredCycles.filter(c => c.isActive === isActive);
        }
        
        filteredCycles.forEach(c => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-bold">${c.name}</td>
                <td>${(() => { const dt = new Date(c.startDate); return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`; })()}</td>
                <td>${(() => { const dt = new Date(c.endDate); return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`; })()}</td>
                <td><span class="badge ${c.type === 'WEEK' || c.type === 'Tuần' || c.type === 'Báo cáo tuần' ? 'bg-info' : (c.type === 'MONTH' || c.type === 'Tháng' || c.type === 'Báo cáo tháng' ? 'bg-primary' : 'bg-secondary')}">${c.type === 'WEEK' || c.type === 'Tuần' || c.type === 'Báo cáo tuần' ? 'Báo cáo tuần' : (c.type === 'MONTH' || c.type === 'Tháng' || c.type === 'Báo cáo tháng' ? 'Báo cáo tháng' : c.type)}</span></td>
                <td>
                    <label class="switch">
                        <input type="checkbox" onchange="window.app.toggleCycleStatus('${c.id}', this.checked)" ${c.isActive ? 'checked' : ''}>
                        <span class="slider round"></span>
                    </label>
                </td>
                <td>
                    <button class="btn-info btn-sm" onclick="window.app.openCycleModal('${c.id}')"><i class="fas fa-edit"></i></button>
                    <button class="btn-danger btn-sm" onclick="window.app.deleteCycle('${c.id}')"><i class="fas fa-trash"></i></button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    openSmartCycleModal() {
        let type = 'Báo cáo tuần';
        let startDate = new Date();
        let latestName = '';
        
        if (!this.cycles || this.cycles.length === 0) {
            // Fallback to current week in Vietnam (Mon - Sun)
            const dayOfWeek = startDate.getDay() === 0 ? 7 : startDate.getDay();
            startDate.setDate(startDate.getDate() - dayOfWeek + 1);
        } else {
            const latestCycle = this.cycles.reduce((latest, current) => {
                return new Date(latest.endDate) > new Date(current.endDate) ? latest : current;
            });
            type = latestCycle.type;
            startDate = new Date(latestCycle.endDate);
            startDate.setDate(startDate.getDate() + 1); // Next day
            latestName = latestCycle.name;
        }
        
        let endDate = new Date(startDate);
        let name = '';

        if (type === 'WEEK' || type.toLowerCase() === 'tuần' || type.toLowerCase() === 'báo cáo tuần') {
            endDate.setDate(startDate.getDate() + 6); // End on Sunday if started on Monday
            
            const sDateStr = startDate.toLocaleDateString('vi-VN');
            const eDateStr = endDate.toLocaleDateString('vi-VN');
            
            let nextWeekNum = null;
            let nextMonth = null;
            
            if (latestName) {
                const match = latestName.match(/Tuần\s+(\d+)\s+tháng\s+(\d+)/i);
                if (match) {
                    let w = parseInt(match[1]);
                    let m = parseInt(match[2]);
                    if (w >= 4) {
                        nextWeekNum = 1;
                        nextMonth = m === 12 ? 1 : m + 1;
                    } else {
                        nextWeekNum = w + 1;
                        nextMonth = m;
                    }
                }
            }
            
            if (nextWeekNum !== null && nextMonth !== null) {
                name = `Tuần ${nextWeekNum} tháng ${nextMonth} (từ ${sDateStr} đến ${eDateStr})`;
            } else {
                // Calculate week of month (Monday as first day of week)
                const firstDay = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
                const firstDayWeekday = firstDay.getDay() === 0 ? 7 : firstDay.getDay();
                const offset = firstDayWeekday - 1;
                let weekNum = Math.ceil((startDate.getDate() + offset) / 7);
                if (weekNum > 4) weekNum = 4; // Cố định 1 tháng có 4 tuần
                
                const month = startDate.getMonth() + 1;
                name = `Tuần ${weekNum} tháng ${month} (từ ${sDateStr} đến ${eDateStr})`;
            }
        } else if (type === 'MONTH' || type.toLowerCase() === 'tháng' || type.toLowerCase() === 'báo cáo tháng') {
            endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0);
            name = `Tháng ${startDate.getMonth() + 1} năm ${startDate.getFullYear()}`;
        } else {
            name = `Chu kỳ tiếp theo`;
        }

        let displayType = type;
        if (type === 'WEEK' || type.toLowerCase() === 'tuần') displayType = 'Báo cáo tuần';
        if (type === 'MONTH' || type.toLowerCase() === 'tháng') displayType = 'Báo cáo tháng';

        document.getElementById('cycle-form').reset();
        document.getElementById('cycle-id').value = '';
        document.getElementById('cycle-name').value = name;
        document.getElementById('cycle-start').value = startDate.toISOString().split('T')[0];
        document.getElementById('cycle-end').value = endDate.toISOString().split('T')[0];
        document.getElementById('cycle-type').value = displayType;
        
        const modalTitle = document.getElementById('cycle-modal-title');
        if (modalTitle) modalTitle.innerText = 'Tạo Chu Kỳ Mới (Smart)';
        
        const submitBtn = document.getElementById('cycle-modal-submit');
        if (submitBtn) submitBtn.innerText = 'Tạo mới';
        
        document.getElementById('cycle-modal').classList.add('active');
    }

    openCycleModal(id = null) {
        document.getElementById('cycle-form').reset();
        const modalTitle = document.getElementById('cycle-modal-title');
        
        if (id) {
            const cycle = this.cycles.find(c => c.id === id);
            document.getElementById('cycle-id').value = cycle.id;
            document.getElementById('cycle-name').value = cycle.name;
            document.getElementById('cycle-start').value = cycle.startDate.split('T')[0];
            document.getElementById('cycle-end').value = cycle.endDate.split('T')[0];
            let displayType = cycle.type;
            if (cycle.type === 'WEEK' || cycle.type.toLowerCase() === 'tuần') displayType = 'Báo cáo tuần';
            if (cycle.type === 'MONTH' || cycle.type.toLowerCase() === 'tháng') displayType = 'Báo cáo tháng';
            document.getElementById('cycle-type').value = displayType;
            if (modalTitle) modalTitle.innerText = 'Chỉnh sửa Chu Kỳ';
            
            const submitBtn = document.getElementById('cycle-modal-submit');
            if (submitBtn) submitBtn.innerHTML = 'Cập nhật';
        } else {
            document.getElementById('cycle-id').value = '';
            if (modalTitle) modalTitle.innerText = 'Tạo Chu Kỳ Mới';
            
            const submitBtn = document.getElementById('cycle-modal-submit');
            if (submitBtn) submitBtn.innerHTML = 'Tạo mới';
        }
        
        document.getElementById('cycle-modal').classList.add('active');
    }

    async saveCycle() {
        const id = document.getElementById('cycle-id').value;
        const data = {
            name: document.getElementById('cycle-name').value,
            startDate: document.getElementById('cycle-start').value,
            endDate: document.getElementById('cycle-end').value,
            type: document.getElementById('cycle-type').value
        };

        try {
            if (id) {
                await window.API.cycles.update(id, data);
            } else {
                const res = await window.API.cycles.create(data);
            }
            this.showToast(id ? 'Đã cập nhật chu kỳ' : 'Đã tạo chu kỳ mới');
            document.getElementById('cycle-modal').classList.remove('active');
            
            // Reload initial data to refresh selects
            await this.loadInitialData();
            this.renderCyclesTable();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async deleteCycle(id) {
        if (!confirm('Bạn có chắc muốn xóa chu kỳ này? Các báo cáo liên quan có thể bị ảnh hưởng.')) return;
        try {
            await window.API.cycles.delete(id);
            this.showToast('Đã xóa chu kỳ thành công');
            await this.loadInitialData();
            this.renderCyclesTable();
        } catch(e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Không thể xóa', 'error');
        }
    }

    async toggleCycleStatus(id, isActive) {
        try {
            await window.API.cycles.updateStatus(id, isActive);
            this.showToast('Đã cập nhật trạng thái');
            await this.loadInitialData();
        } catch (e) {
            this.showToast('Có lỗi xảy ra', 'error');
            this.renderCyclesTable(); // revert UI
        }
    }

    renderDepartmentsTable() {
        // Just a placeholder since departments table wasn't in the original HTML, 
        // but if added, we would render here.
        // I will add a dynamic rendering to a section if it exists.
        const section = document.getElementById('section-departments');
        if (!section) return;
        
        if (!section.querySelector('.data-table')) {
            section.innerHTML = `
                <div class="action-bar">
                    <button class="btn-primary" onclick="document.getElementById('department-modal').classList.add('active');"><i class="fas fa-plus"></i> Thêm Phòng Ban</button>
                </div>
                <div class="table-container glass-card mt-20">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Tên Phòng Ban</th>
                                <th>Mã Phòng</th>
                                <th>Thao tác</th>
                            </tr>
                        </thead>
                        <tbody id="depts-tbody"></tbody>
                    </table>
                </div>
            `;
            
            const deptForm = document.getElementById('department-form');
            if (deptForm) deptForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const name = document.getElementById('dept-name').value;
                const code = document.getElementById('dept-code').value;
                try {
                    await window.API.departments.create({ name, code });
                    this.showToast('Đã tạo phòng ban');
                    document.getElementById('department-modal').classList.remove('active');
                    await this.loadInitialData();
                    this.renderDepartmentsTable();
                } catch(err) {
                    this.showToast('Lỗi: ' + ((err.response && err.response.data && err.response.data.error) || ''), 'error');
                }
            });
        }
        
        const tbody = document.getElementById('depts-tbody');
        tbody.innerHTML = '';
        this.departments.forEach(d => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-bold">${d.name}</td>
                <td>${d.code || ''}</td>
                <td>
                    <button class="btn-danger btn-sm" onclick="window.app.deleteDepartment('${d.id}')"><i class="fas fa-trash"></i></button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    async deleteDepartment(id) {
        if (!confirm('Bạn có chắc muốn xóa phòng ban này?')) return;
        try {
            await window.API.departments.delete(id);
            this.showToast('Đã xóa');
            await this.loadInitialData();
            this.renderDepartmentsTable();
        } catch(e) {
            this.showToast('Không thể xóa', 'error');
        }
    }

    renderDirectorsTable() {
        const section = document.getElementById('section-directors');
        if (!section) return;
        
        if (!section.querySelector('.data-table')) {
            section.innerHTML = `
                <div class="action-bar">
                    <button class="btn-primary" onclick="window.app.openDirectorModal()"><i class="fas fa-plus"></i> Thêm Người Chỉ Đạo</button>
                </div>
                <div class="table-container glass-card mt-20">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Tên Người Chỉ Đạo</th>
                                <th>Chức vụ / Ghi chú</th>
                                <th>Thao tác</th>
                            </tr>
                        </thead>
                        <tbody id="directors-tbody"></tbody>
                    </table>
                </div>
            `;
            
            const dirForm = document.getElementById('director-form');
            if (dirForm) dirForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const id = document.getElementById('director-id').value;
                const name = document.getElementById('director-name').value;
                const title = document.getElementById('director-title').value;
                try {
                    if (id) {
                        await window.API.directors.update(id, { name, title });
                        this.showToast('Đã cập nhật người chỉ đạo');
                    } else {
                        await window.API.directors.create({ name, title });
                        this.showToast('Đã tạo người chỉ đạo');
                    }
                    window.closeModal('director-modal');
                    await this.loadInitialData();
                    this.renderDirectorsTable();
                } catch(err) {
                    this.showToast('Lỗi: ' + ((err.response && err.response.data && err.response.data.error) || ''), 'error');
                }
            });
        }
        
        const tbody = document.getElementById('directors-tbody');
        tbody.innerHTML = '';
        this.directors.forEach(d => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-bold">${d.name}</td>
                <td>${d.title || ''}</td>
                <td>
                    <button class="btn-info btn-sm" onclick="window.app.editDirector('${d.id}')"><i class="fas fa-edit"></i></button>
                    <button class="btn-danger btn-sm" onclick="window.app.deleteDirector('${d.id}')"><i class="fas fa-trash"></i></button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    openDirectorModal() {
        document.getElementById('director-id').value = '';
        document.getElementById('director-name').value = '';
        document.getElementById('director-title').value = '';
        document.getElementById('director-modal-title').innerText = 'Thêm Người Chỉ Đạo';
        document.getElementById('director-modal').classList.add('active');
    }

    editDirector(id) {
        const d = this.directors.find(x => x.id === id);
        if (!d) return;
        document.getElementById('director-id').value = d.id;
        document.getElementById('director-name').value = d.name;
        document.getElementById('director-title').value = d.title || '';
        document.getElementById('director-modal-title').innerText = 'Sửa Người Chỉ Đạo';
        document.getElementById('director-modal').classList.add('active');
    }

    async deleteDirector(id) {
        if (!confirm('Bạn có chắc muốn xóa người chỉ đạo này?')) return;
        try {
            await window.API.directors.delete(id);
            this.showToast('Đã xóa');
            await this.loadInitialData();
            this.renderDirectorsTable();
        } catch(e) {
            this.showToast('Không thể xóa', 'error');
        }
    }

    async loadUsers() {
        if (this.user.role !== 'ADMIN') return;
        try {
            const res = await window.API.users.getAll();
            this.users = res.data;
            this.renderUsersTable();
        } catch (e) {
            console.error(e);
        }
    }

    renderUsersTable() {
        const section = document.getElementById('section-users');
        if (!section) return;
        
        if (!section.querySelector('.data-table')) {
            section.innerHTML = `
                <div class="action-bar">
                    <button class="btn-primary" onclick="window.app.openUserModal()"><i class="fas fa-plus"></i> Thêm Người Dùng</button>
                </div>
                <div class="table-container glass-card mt-20">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>Tên Đăng Nhập</th>
                                <th>Họ Tên</th>
                                <th>Quyền</th>
                                <th>Phòng Ban</th>
                                <th>Thao tác</th>
                            </tr>
                        </thead>
                        <tbody id="users-tbody"></tbody>
                    </table>
                </div>
            `;
            
            const uForm = document.getElementById('user-form');
            if (uForm) uForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.saveUser();
            });

            const uRole = document.getElementById('user-form-role');
            if (uRole) uRole.addEventListener('change', (e) => {
                document.getElementById('user-dept-group').style.display = e.target.value === 'ADMIN' ? 'none' : 'block';
            });
        }
        
        const tbody = document.getElementById('users-tbody');
        tbody.innerHTML = '';
        this.users.forEach(u => {
            const dept = this.departments.find(d => d.id === u.departmentId);
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="font-bold">${u.username}</td>
                <td>${u.fullName}</td>
                <td><span class="badge ${u.role === 'ADMIN' ? 'bg-danger' : 'bg-info'}">${u.role === 'ADMIN' ? 'Quản trị' : 'Lãnh đạo'}</span></td>
                <td>${dept ? dept.name : '-'}</td>
                <td>
                    <button class="btn-info btn-sm" onclick="window.app.openUserModal('${u.id}')"><i class="fas fa-edit"></i></button>
                    <button class="btn-danger btn-sm" onclick="window.app.deleteUser('${u.id}')"><i class="fas fa-trash"></i></button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    openUserModal(id = null) {
        document.getElementById('user-form').reset();
        
        const deptSelect = document.getElementById('user-department');
        deptSelect.innerHTML = '<option value="">Chọn phòng ban...</option>' + this.departments.map(d => `<option value="${d.id}">${d.name}</option>`).join('');

        if (id) {
            const u = this.users.find(x => x.id === id);
            document.getElementById('user-id').value = u.id;
            document.getElementById('user-username').value = u.username;
            document.getElementById('user-username').disabled = true; // Not allowing username change
            document.getElementById('user-form-fullname').value = u.fullName;
            document.getElementById('user-form-role').value = u.role;
            if (u.departmentId) document.getElementById('user-department').value = u.departmentId;
            document.getElementById('user-password').required = false;
        } else {
            document.getElementById('user-id').value = '';
            document.getElementById('user-username').value = '';
            document.getElementById('user-username').disabled = false;
            document.getElementById('user-form-fullname').value = '';
            document.getElementById('user-password').value = '';
            document.getElementById('user-password').required = true;
        }
        
        document.getElementById('user-form-role').dispatchEvent(new Event('change'));
        document.getElementById('user-modal').classList.add('active');
    }

    async saveUser() {
        const id = document.getElementById('user-id').value;
        const data = {
            username: document.getElementById('user-username').value,
            fullName: document.getElementById('user-form-fullname').value,
            role: document.getElementById('user-form-role').value,
            departmentId: document.getElementById('user-department').value || null
        };
        const pass = document.getElementById('user-password').value;
        if (pass) data.password = pass;

        try {
            if (id) {
                await window.API.users.update(id, data);
            } else {
                await window.API.users.create(data);
            }
            this.showToast(id ? 'Đã cập nhật' : 'Đã tạo người dùng');
            document.getElementById('user-modal').classList.remove('active');
            await this.loadUsers();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async deleteUser(id) {
        if (!confirm('Bạn có chắc muốn xóa người dùng này?')) return;
        try {
            await window.API.users.delete(id);
            this.showToast('Đã xóa');
            await this.loadUsers();
        } catch(e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Không thể xóa', 'error');
        }
    }

    // --- CUSTOM FIELDS (TASKS) ---

    switchCustomFieldTab(tabName) {
        document.getElementById('tab-task-custom-fields').classList.add('hidden');
        document.getElementById('tab-report-custom-fields').classList.add('hidden');
        document.getElementById('btn-tab-task-cf').classList.replace('btn-primary', 'btn-secondary');
        document.getElementById('btn-tab-report-cf').classList.replace('btn-primary', 'btn-secondary');

        if (tabName === 'task') {
            document.getElementById('tab-task-custom-fields').classList.remove('hidden');
            document.getElementById('btn-tab-task-cf').classList.replace('btn-secondary', 'btn-primary');
        } else if (tabName === 'report') {
            document.getElementById('tab-report-custom-fields').classList.remove('hidden');
            document.getElementById('btn-tab-report-cf').classList.replace('btn-secondary', 'btn-primary');
        }
    }

    async loadCustomFields() {
        if (this.user.role !== 'ADMIN') return;
        try {
            const res = await window.API.customFields.getAll();
            this.customFields = res.data;
            this.renderCustomFieldsTable();
        } catch (e) { console.error(e); }
    }

    renderCustomFieldsTable() {
        const tbody = document.getElementById('custom-fields-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        const dataTypeLabels = {
            'text': 'Văn bản',
            'number': 'Số',
            'date': 'Ngày tháng',
            'select': 'Lựa chọn'
        };

        const renderFieldRow = (ff, isFixed) => {
            const tr = document.createElement('tr');
            if (isFixed) {
                tr.style.backgroundColor = '#f8f9fa';
                tr.innerHTML = `
                    <td><span class="badge bg-secondary">Mặc định hệ thống</span></td>
                    <td class="font-bold" style="color: #666;">${ff.fieldName}</td>
                    <td style="color: #666;">${ff.fieldLabel}</td>
                    <td>Thông tin nhiệm vụ</td>
                    <td>${dataTypeLabels[ff.fieldType] || ff.fieldType}</td>
                    <td>${ff.isRequired ? '<span class="text-danger"><i class="fas fa-check"></i> Có</span>' : 'Không'}</td>
                    <td style="color: #999; font-style: italic; font-size: 0.9em;">Không thể sửa/xóa</td>
                `;
            } else {
                tr.innerHTML = `
                    <td><span class="badge bg-primary">Trường động</span></td>
                    <td class="font-bold text-primary">${ff.fieldName}</td>
                    <td>${ff.fieldLabel}</td>
                    <td>${ff.fieldCategory === 'task_progress' ? 'Cập nhật tiến độ' : 'Thông tin nhiệm vụ'}</td>
                    <td>${dataTypeLabels[ff.fieldType] || ff.fieldType}</td>
                    <td>${ff.isRequired ? '<span class="text-danger"><i class="fas fa-check"></i> Có</span>' : 'Không'}</td>
                    <td>
                        <button class="btn-info btn-sm" onclick="window.app.editCustomField('${ff.id}')"><i class="fas fa-edit"></i></button>
                        <button class="btn-danger btn-sm" onclick="window.app.deleteCustomField('${ff.id}')"><i class="fas fa-trash"></i></button>
                    </td>
                `;
            }
            tbody.appendChild(tr);
        };

        if (this.taskCategories && this.taskCategories.length > 0) {
            // Populate filter dropdown if empty
            const filterSelect = document.getElementById('filter-cf-task-type');
            if (filterSelect && filterSelect.options.length <= 1) {
                this.taskCategories.forEach(cat => {
                    const opt = document.createElement('option');
                    opt.value = cat.id;
                    opt.textContent = cat.name;
                    filterSelect.appendChild(opt);
                });
            }

            const selectedType = filterSelect ? filterSelect.value : '';
            const searchInput = document.getElementById('filter-cf-search');
            const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

            this.taskCategories.forEach(cat => {
                if (selectedType && String(cat.id) !== selectedType) return;

                const catCustomFields = this.customFields.filter(cf => String(cf.taskType) === String(cat.id) || cf.taskType === "ALL");
                const allFields = catCustomFields.map(f => ({...f, isFixed: f.isSystem === true}));

                const filteredFields = allFields.filter(f => {
                    if (!searchVal) return true;
                    const fName = (f.fieldName || '').toLowerCase();
                    const fLabel = (f.fieldLabel || '').toLowerCase();
                    return fName.includes(searchVal) || fLabel.includes(searchVal);
                });

                if (filteredFields.length > 0) {
                    const headerTr = document.createElement('tr');
                    headerTr.innerHTML = `
                        <td colspan="7" style="background-color: #e2e8f0; font-weight: bold; font-size: 1.05em; color: var(--primary); padding-top: 15px;">
                            <i class="fas fa-folder-open"></i> Loại nhiệm vụ: ${cat.name}
                        </td>
                    `;
                    tbody.appendChild(headerTr);
                    
                    filteredFields.forEach(f => {
                        renderFieldRow(f, f.isFixed);
                    });
                }
            });
        } else {
            // Hiển thị fallback nếu không có loại nhiệm vụ
            const catCustomFields = this.customFields;
            catCustomFields.forEach(cf => renderFieldRow(cf, cf.isSystem === true));
        }
    }

    openCustomFieldModal() {
        document.getElementById('custom-field-form').reset();
        document.getElementById('cf-id').value = '';
        document.getElementById('custom-field-modal').classList.add('active');
    }

    editCustomField(id) {
        const cf = this.customFields.find(c => c.id === id);
        if (!cf) return;
        
        document.getElementById('cf-id').value = cf.id;
        document.getElementById('cf-task-type').value = cf.taskType;
        document.getElementById('cf-name').value = cf.fieldName;
        document.getElementById('cf-label').value = cf.fieldLabel;
        document.getElementById('cf-category').value = cf.fieldCategory || 'task_info';
        document.getElementById('cf-type').value = cf.fieldType;
        document.getElementById('cf-required').checked = cf.isRequired;
        
        document.getElementById('custom-field-modal').classList.add('active');
    }

    async deleteCustomField(id) {
        if (!confirm('Bạn có chắc muốn xóa cấu hình trường động này?')) return;
        try {
            await window.API.customFields.delete(id);
            this.showToast('Đã xóa thành công');
            await this.loadCustomFields();
        } catch(e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Lỗi', 'error');
        }
    }

    // --- REPORT CUSTOM FIELDS LOGIC ---
    async loadReportCustomFields() {
        if (this.user.role !== 'ADMIN') return;
        try {
            const res = await window.API.reportCustomFields.getAll();
            this.reportCustomFields = res.data;
            this.renderReportCustomFieldsTable();
        } catch (e) { console.error(e); }
    }

    renderReportCustomFieldsTable() {
        const tbody = document.getElementById('report-custom-fields-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        const typeLabels = {
            'WEEK': 'Báo cáo theo Tuần',
            'MONTH': 'Báo cáo theo Tháng',
            'QUARTER': 'Báo cáo theo Quý',
            'YEAR': 'Báo cáo theo Năm'
        };
        const dataTypeLabels = {
            'text': 'Văn bản',
            'number': 'Số',
            'date': 'Ngày tháng',
            'select': 'Lựa chọn'
        };
        
        const fixedReportFields = [
            { fieldKey: 'department_id', fieldLabel: 'Phòng ban báo cáo', fieldType: 'select', isRequired: true },
            { fieldKey: 'cycle_id', fieldLabel: 'Chu kỳ báo cáo', fieldType: 'select', isRequired: true },
            { fieldKey: 'content', fieldLabel: 'Nội dung tổng hợp', fieldType: 'text', isRequired: true },
            { fieldKey: 'status', fieldLabel: 'Trạng thái', fieldType: 'select', isRequired: true },
            { fieldKey: 'submitted_at', fieldLabel: 'Ngày nộp', fieldType: 'date', isRequired: true }
        ];

        fixedReportFields.forEach(ff => {
            const tr = document.createElement('tr');
            tr.style.backgroundColor = '#f8f9fa';
            tr.innerHTML = `
                <td><span class="badge bg-secondary">Mặc định hệ thống</span></td>
                <td class="font-bold" style="color: #666;">${ff.fieldKey}</td>
                <td style="color: #666;">${ff.fieldLabel}</td>
                <td>${dataTypeLabels[ff.fieldType] || ff.fieldType}</td>
                <td>${ff.isRequired ? '<span style="color:red">Có</span>' : 'Không'}</td>
                <td style="color: #999; font-style: italic; font-size: 0.9em;">Không thể sửa/xóa</td>
            `;
            tbody.appendChild(tr);
        });
        
        const fields = this.reportCustomFields || [];
        fields.forEach(f => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${typeLabels[f.reportType] || f.reportType}</td>
                <td>${f.fieldKey}</td>
                <td>${f.fieldLabel}</td>
                <td>${dataTypeLabels[f.fieldType] || f.fieldType}</td>
                <td>${f.isRequired ? '<span style="color:red">Có</span>' : 'Không'}</td>
                <td>
                    <button class="btn-info btn-sm" onclick="window.app.editReportCustomField('${f.id}')"><i class="fas fa-edit"></i> Sửa</button>
                    <button class="btn-danger btn-sm" onclick="window.app.deleteReportCustomField('${f.id}')"><i class="fas fa-trash"></i> Xóa</button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    openReportCustomFieldModal() {
        document.getElementById('report-cf-form').reset();
        document.getElementById('rcf-id').value = '';
        document.getElementById('report-cf-modal').classList.add('active');
    }

    editReportCustomField(id) {
        const cf = this.reportCustomFields.find(c => c.id === id);
        if (!cf) return;
        
        document.getElementById('rcf-id').value = cf.id;
        document.getElementById('rcf-report-type').value = cf.reportType;
        document.getElementById('rcf-name').value = cf.fieldKey;
        document.getElementById('rcf-label').value = cf.fieldLabel;
        document.getElementById('rcf-type').value = cf.fieldType;
        document.getElementById('rcf-required').checked = cf.isRequired;
        
        document.getElementById('report-cf-modal').classList.add('active');
    }

    async deleteReportCustomField(id) {
        if (!confirm('Bạn có chắc muốn xóa trường động báo cáo này?')) return;
        try {
            await window.API.reportCustomFields.delete(id);
            this.showToast('Đã xóa thành công');
            await this.loadReportCustomFields();
        } catch(e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Lỗi', 'error');
        }
    }

    // --- TASKS LOGIC ---
    toggleTaskViewMode(mode) {
        this.taskViewMode = mode;
        const btnDetail = document.getElementById('btn-view-detail');
        const btnOverview = document.getElementById('btn-view-overview');
        
        if (mode === 'detail') {
            if (btnDetail) {
                btnDetail.classList.add('active-mode');
            }
            if (btnOverview) {
                btnOverview.classList.remove('active-mode');
            }
            
            const tblContainer = document.getElementById('tasks-table-container');
            if (tblContainer) tblContainer.classList.remove('hidden');
            const overviewContainer = document.getElementById('tasks-overview-container');
            if (overviewContainer) overviewContainer.classList.add('hidden');
        } else {
            if (btnOverview) {
                btnOverview.classList.add('active-mode');
            }
            if (btnDetail) {
                btnDetail.classList.remove('active-mode');
            }
            
            const tblContainer = document.getElementById('tasks-table-container');
            if (tblContainer) tblContainer.classList.add('hidden');
            const overviewContainer = document.getElementById('tasks-overview-container');
            if (overviewContainer) overviewContainer.classList.remove('hidden');
        }
        this.renderTasksTable();
    }

    renderTasksOverview(tasks) {
        const container = document.getElementById('tasks-overview-container');
        if (!container) return;
        container.innerHTML = '';
        
        // Group by department
        const grouped = {};
        tasks.forEach(t => {
            const deptId = t.phong_chu_tri_id || 'unknown';
            if (!grouped[deptId]) {
                const dept = this.departments.find(d => String(d.id) === String(deptId));
                grouped[deptId] = {
                    name: dept ? dept.name : 'Chưa phân công',
                    tasks: [],
                    counts: { '1': 0, '2': 0, '3': 0, '4': 0 }
                };
            }
            grouped[deptId].tasks.push(t);
            const p = String(t.tien_do_thuc_hien);
            if (grouped[deptId].counts[p] !== undefined) {
                grouped[deptId].counts[p]++;
            }
        });

        // Render cards
        const sortedDeptIds = Object.keys(grouped).sort((a,b) => grouped[b].tasks.length - grouped[a].tasks.length);
        sortedDeptIds.forEach(deptId => {
            const group = grouped[deptId];
            const total = group.tasks.length;
            
            let tasksHtml = '<div style="overflow-x: auto;"><table class="data-table mt-10" style="white-space: nowrap;"><thead><tr>' +
                '<th>Tháng thực hiện</th>' +
                '<th>Thông báo KL</th>' +
                '<th>Số/Trích yếu</th>' +
                '<th>Nội dung</th>' +
                '<th>Người chỉ đạo</th>' +
                '<th>Thời hạn</th>' +
                '<th>Kết quả</th>' +
                '<th>Tiến độ</th>' +
                '</tr></thead><tbody>';
            group.tasks.forEach(t => {
                const progressLabels = {
                    1: '<span class="badge bg-info">Đang thực hiện - Trong hạn</span>',
                    2: '<span class="badge bg-danger">Đang thực hiện - Trễ hạn</span>',
                    3: '<span class="badge bg-success">Hoàn thành - Đúng hạn</span>',
                    4: '<span class="badge bg-danger">Hoàn thành - Trễ hạn</span>'
                };
                
                const formatMonthVN = (m) => m ? 'Tháng ' + String(m).split('-').reverse().join('/') : '';
                const formatDate = (dateStr) => {
                    if (!dateStr) return '';
                    const dt = new Date(dateStr);
                    if (isNaN(dt.getTime())) return '';
                    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
                };
                
                let directorName = t.nguoi_chi_dao || '';
                if (this.directors && this.directors.length > 0) {
                    const d = this.directors.find(x => x.id === t.nguoi_chi_dao);
                    if (d) directorName = d.name;
                }

                tasksHtml += `
                    <tr>
                        <td>${formatMonthVN(t.thang_thuc_hien)}</td>
                        <td>${t.thong_bao_ket_luan || ''}</td>
                        <td style="white-space: normal; min-width: 150px;">${t.so_phat_hanh ? '<strong>' + t.so_phat_hanh + '</strong><br/>' : ''}${t.trich_yeu || ''}</td>
                        <td style="white-space: normal; min-width: 250px;">${t.noi_dung || t.noi_dung_chi_dao || ''}</td>
                        <td>${directorName}</td>
                        <td>${formatDate(t.thoi_han_yeu_cau) || formatDate(t.thoi_han_hoan_thanh) || ''}</td>
                        <td style="white-space: normal; min-width: 200px;">${t.ket_qua_thuc_hien || ''}</td>
                        <td>${progressLabels[t.tien_do_thuc_hien] || ''}</td>
                    </tr>
                `;
            });
            tasksHtml += '</tbody></table></div>';

            const card = document.createElement('div');
            card.className = 'glass-card mb-20';
            card.style = 'padding: 0; overflow: hidden;';
            card.innerHTML = `
                <div class="overview-dept-header" style="display: flex; justify-content: space-between; align-items: center; cursor: pointer; padding: 15px 20px; background: rgba(255,255,255,0.05); transition: background 0.3s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'" onclick="this.nextElementSibling.classList.toggle('hidden')">
                    <h3 style="margin: 0; color: var(--primary-color); font-size: 1.1em;"><i class="fas fa-building"></i> ${group.name} (Tổng: ${total})</h3>
                    <div class="overview-stats" style="display: flex; gap: 10px; align-items: center;">
                        <span class="badge bg-info">Trong hạn: ${group.counts['1']}</span>
                        <span class="badge bg-danger">Trễ hạn: ${group.counts['2']}</span>
                        <span class="badge bg-success">HT Đúng hạn: ${group.counts['3']}</span>
                        <span class="badge bg-danger">HT Trễ hạn: ${group.counts['4']}</span>
                        <i class="fas fa-chevron-down" style="margin-left: 10px; color: #999;"></i>
                    </div>
                </div>
                <div class="overview-dept-content hidden" style="padding: 15px 20px; border-top: 1px solid rgba(255,255,255,0.1);">
                    ${tasksHtml}
                </div>
            `;
            container.appendChild(card);
        });
        
        if (sortedDeptIds.length === 0) {
            container.innerHTML = '<div style="text-align: center; padding: 30px; color: #999; background: var(--glass-bg); border-radius: 8px;">Không có nhiệm vụ nào</div>';
        }
    }

    async loadTasks() {
        try {
            // Load custom fields first to render dynamic table headers properly
            const cfRes = await window.API.customFields.getAll();
            this.customFields = cfRes.data;
            
            const month = document.getElementById('filter-task-month')?.value || '';
            const type = document.getElementById('filter-task-type')?.value || '1';
            
            const params = { taskType: type };
            if (month) params.month = month;
            
            const res = await window.API.tasks.getAll(params);
            this.tasks = res.data;
            this.currentPage = 1; // Reset to page 1 on new load
            
            // Populate TBKL dropdown if type === 3
            if (String(type) === "3") {
                const tbklSelect = document.getElementById('filter-task-tbkl');
                if (tbklSelect) {
                    const uniqueTBKL = [...new Set(this.tasks.map(t => t.thong_bao_ket_luan).filter(Boolean))].sort();
                    const currentValue = tbklSelect.value;
                    let optionsHTML = '<option value="">-- Tất cả Thông báo KL --</option>';
                    uniqueTBKL.forEach(tbkl => {
                        optionsHTML += `<option value="${tbkl}">${tbkl}</option>`;
                    });
                    tbklSelect.innerHTML = optionsHTML;
                    if (uniqueTBKL.includes(currentValue)) {
                        tbklSelect.value = currentValue;
                    } else {
                        tbklSelect.value = "";
                    }
                }
            }
            
            this.renderTasksTable();
        } catch (e) { console.error(e); }
    }

    renderTasksTable() {
        const type = document.getElementById('filter-task-type').value || "1";
        const thead = document.getElementById('tasks-thead');
        const tbody = document.getElementById('tasks-tbody');
        if (!thead || !tbody) return;
        
        const tbklContainer = document.getElementById('filter-tbkl-container');
        if (tbklContainer) {
            tbklContainer.style.display = (String(type) === "3") ? 'flex' : 'none';
        }
        
        const activeCustomFields = this.customFields.filter(f => (String(f.taskType) === String(type) || f.taskType === "ALL") && !f.isSystem);
        
        // Define Headers
        let headersHTML = '<tr>';
        if (this.user && this.user.role === 'ADMIN') {
            headersHTML += `<th style="width: 40px; text-align: center;"><input type="checkbox" id="task-select-all" onclick="window.app.toggleTaskSelectAll(this)"></th>`;
        }
        if (String(type) === "1") {
            headersHTML += `<th>Tháng thực hiện</th><th>Số phát hành</th><th>Trích yếu</th><th>Phòng chủ trì</th><th>Tiến độ</th>`;
        } else if (String(type) === "2") {
            headersHTML += `<th>Tháng thực hiện</th><th>Nội dung</th><th>Phòng chủ trì</th><th>Tiến độ</th><th>Kết quả</th>`;
        } else if (String(type) === "3") {
            headersHTML += `<th>Tháng thực hiện</th><th>Nội dung thực hiện</th><th>Phòng chủ trì</th><th>Thời hạn</th><th>Tiến độ</th>`;
        } else {
            headersHTML += `<th>Tháng thực hiện</th><th>Nội dung nhiệm vụ</th><th>Phòng chủ trì</th><th>Tiến độ</th>`;
        }
        // Removed dynamic headers from list view per user request
        
        headersHTML += `<th>Thao tác</th></tr>`;
        thead.innerHTML = headersHTML;
        
        // Define Body
        tbody.innerHTML = '';
        
        // Filter locally in case data was not fully filtered by backend due to params
        let filteredTasks = this.tasks.filter(t => String(t.taskType) === String(type));
        const month = document.getElementById('filter-task-month')?.value;
        const deptId = document.getElementById('filter-task-dept')?.value;
        const directorId = document.getElementById('filter-task-director')?.value;
        const progress = document.getElementById('filter-task-progress')?.value;
        const search = document.getElementById('filter-task-search')?.value?.toLowerCase();
        const tbkl = document.getElementById('filter-task-tbkl')?.value;

        if (month) filteredTasks = filteredTasks.filter(t => t.thang_thuc_hien === month);
        if (deptId) filteredTasks = filteredTasks.filter(t => t.phong_chu_tri_id === deptId);
        if (directorId) filteredTasks = filteredTasks.filter(t => t.nguoi_chi_dao === directorId);
        if (progress) filteredTasks = filteredTasks.filter(t => String(t.tien_do_thuc_hien) === progress);
        if (tbkl) filteredTasks = filteredTasks.filter(t => t.thong_bao_ket_luan === tbkl);
        if (search) {
            filteredTasks = filteredTasks.filter(t => 
                (t.trich_yeu && t.trich_yeu.toLowerCase().includes(search)) ||
                (t.noi_dung && t.noi_dung.toLowerCase().includes(search)) ||
                (t.thong_bao_ket_luan && t.thong_bao_ket_luan.toLowerCase().includes(search)) ||
                (t.so_phat_hanh && t.so_phat_hanh.toLowerCase().includes(search)) ||
                (t.ket_qua_thuc_hien && t.ket_qua_thuc_hien.toLowerCase().includes(search)) ||
                (t.noi_dung_chi_dao && t.noi_dung_chi_dao.toLowerCase().includes(search))
            );
        }
        
        if (this.taskViewMode === 'overview') {
            this.renderTasksOverview(filteredTasks);
            // Hide pagination container when in overview mode
            const paginationContainer = document.getElementById('tasks-pagination');
            if (paginationContainer) paginationContainer.innerHTML = '';
            return;
        }
        
        const progressLabels = {
            1: '<span class="badge bg-info">Đang thực hiện - Trong hạn</span>',
            2: '<span class="badge bg-danger">Đang thực hiện - Trễ hạn</span>',
            3: '<span class="badge bg-success">Hoàn thành - Đúng hạn</span>',
            4: '<span class="badge bg-danger">Hoàn thành - Trễ hạn</span>'
        };

        const totalItems = filteredTasks.length;
        const totalPages = Math.ceil(totalItems / this.itemsPerPage) || 1;
        if (this.currentPage > totalPages) this.currentPage = totalPages;
        if (this.currentPage < 1) this.currentPage = 1;
        
        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = startIndex + this.itemsPerPage;
        const paginatedTasks = filteredTasks.slice(startIndex, endIndex);

        paginatedTasks.forEach(t => {
            const dept = this.departments.find(d => d.id === t.phong_chu_tri_id);
            const tr = document.createElement('tr');
            let trHTML = '';
            
            if (this.user && this.user.role === 'ADMIN') {
                trHTML += `<td style="text-align: center;"><input type="checkbox" class="task-checkbox" value="${t.id}" onchange="window.app.updateBulkDeleteCount()"></td>`;
            }
            
            const formatMonthVN = (m) => m ? 'Tháng ' + String(m).split('-').reverse().join('/') : '';
            const formatDateWithRemaining = (dateStr, progress) => {
                if (!dateStr) return '';
                const dt = new Date(dateStr);
                if (isNaN(dt.getTime())) return '';
                let result = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
                
                if (String(progress) === "3" || String(progress) === "4") return result;

                const today = new Date();
                today.setHours(0,0,0,0);
                const deadline = new Date(dt);
                deadline.setHours(0,0,0,0);
                const diffTime = deadline - today;
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                
                if (diffDays > 0) result += `<br><small style="color: var(--info); font-weight: bold;">(Còn ${diffDays} ngày)</small>`;
                else if (diffDays === 0) result += `<br><small style="color: var(--warning); font-weight: bold;">(Đến hạn hôm nay)</small>`;
                else result += `<br><small style="color: var(--danger); font-weight: bold;">(Trễ ${Math.abs(diffDays)} ngày)</small>`;
                
                return result;
            };

            if (String(type) === "1") {
                trHTML += `<td>${formatMonthVN(t.thang_thuc_hien)}</td><td>${t.so_phat_hanh || ''}</td><td>${t.trich_yeu || ''}</td><td>${dept ? dept.name : ''}</td><td>${progressLabels[t.tien_do_thuc_hien] || ''}</td>`;
            } else if (String(type) === "2") {
                trHTML += `<td>${formatMonthVN(t.thang_thuc_hien)}</td><td>${t.noi_dung || ''}</td><td>${dept ? dept.name : ''}</td><td>${progressLabels[t.tien_do_thuc_hien] || ''}</td><td>${t.ket_qua_thuc_hien || ''}</td>`;
            } else if (String(type) === "3") {
                trHTML += `<td>${formatMonthVN(t.thang_thuc_hien)}</td><td>${t.noi_dung || ''}</td><td>${dept ? dept.name : ''}</td><td>${formatDateWithRemaining(t.thoi_han_yeu_cau, t.tien_do_thuc_hien)}</td><td>${progressLabels[t.tien_do_thuc_hien] || ''}</td>`;
            } else {
                trHTML += `<td>${formatMonthVN(t.thang_thuc_hien)}</td><td>${t.noi_dung || ''}</td><td>${dept ? dept.name : ''}</td><td>${progressLabels[t.tien_do_thuc_hien] || ''}</td>`;
            }
            
            // Removed dynamic data columns from list view per user request
            
            const isAssigned = (this.user.departmentId === t.phong_chu_tri_id);
            const canEdit = this.user.role === 'ADMIN' || isAssigned;
            
            trHTML += `<td style="white-space: nowrap;">
                <button class="btn-secondary btn-sm" onclick="window.app.viewTask('${t.id}')" title="Xem chi tiết"><i class="fas fa-eye"></i> Xem</button>
                ${canEdit ? `<button class="btn-info btn-sm" onclick="window.app.openTaskModal('${t.id}')" title="Cập nhật tiến độ/kết quả"><i class="fas fa-edit"></i> Cập nhật</button>` : ''}
                ${this.user.role === 'ADMIN' ? `<button class="btn-danger btn-sm" onclick="window.app.deleteTask('${t.id}')" title="Xóa nhiệm vụ"><i class="fas fa-trash"></i></button>` : ''}
            </td>`;
            
            tr.innerHTML = trHTML;
            tbody.appendChild(tr);
        });

        this.renderPaginationControls(totalItems, totalPages);
        this.drawTasksCharts(filteredTasks);
    }

    goToPage(page) {
        this.currentPage = page;
        this.renderTasksTable();
    }

    renderPaginationControls(totalItems, totalPages) {
        const container = document.getElementById('tasks-pagination');
        if (!container) return;
        
        if (totalItems <= this.itemsPerPage) {
            container.innerHTML = '';
            return;
        }

        let html = `
            <button ${this.currentPage === 1 ? 'disabled' : ''} onclick="window.app.goToPage(1)">«</button>
            <button ${this.currentPage === 1 ? 'disabled' : ''} onclick="window.app.goToPage(${this.currentPage - 1})">‹</button>
            <span class="pagination-info">Trang ${this.currentPage} / ${totalPages} (${totalItems} bản ghi)</span>
            <button ${this.currentPage === totalPages ? 'disabled' : ''} onclick="window.app.goToPage(${this.currentPage + 1})">›</button>
            <button ${this.currentPage === totalPages ? 'disabled' : ''} onclick="window.app.goToPage(${totalPages})">»</button>
        `;
        container.innerHTML = html;
    }

    async renderTaskDashboard() {
        const fType = document.getElementById('filter-task-type-dashboard') ? document.getElementById('filter-task-type-dashboard').value : '';
        const fMonth = document.getElementById('filter-task-month-dashboard') ? document.getElementById('filter-task-month-dashboard').value : '';
        const fDept = document.getElementById('filter-task-dept-dashboard') ? document.getElementById('filter-task-dept-dashboard').value : '';

        try {
            const res = await window.API.tasks.getAll({});
            const allTasks = res.data;
            
            const filtered = allTasks.filter(t => {
                if (fType && String(t.taskType) !== String(fType)) return false;
                if (fMonth && t.thang_thuc_hien !== fMonth) return false;
                if (fDept && t.phong_chu_tri_id !== fDept) return false;
                return true;
            });

            this.drawTasksCharts(filtered);
        } catch (e) {
            console.error("Failed to load tasks for dashboard", e);
        }
    }

    drawTasksCharts(filteredTasks) {
        // 1. Status Pie Chart
        const canvas = document.getElementById('tasksChart');
        if (canvas) {
            let notStarted = 0, inProgress = 0, completed = 0, overdue = 0;
            filteredTasks.forEach(t => {
                const p = String(t.tien_do_thuc_hien);
                if (p === "1") notStarted++;
                else if (p === "2") inProgress++;
                else if (p === "3") completed++;
                else if (p === "4") overdue++;
            });

            if (window.tasksChartInstance) window.tasksChartInstance.destroy();

            window.tasksChartInstance = new Chart(canvas, {
                type: 'pie',
                data: {
                    labels: ['Đang thực hiện - Trong hạn', 'Đang thực hiện - Trễ hạn', 'Hoàn thành - Đúng hạn', 'Hoàn thành - Trễ hạn'],
                    datasets: [{
                        data: [notStarted, inProgress, completed, overdue],
                        backgroundColor: [
                            'rgba(54, 162, 235, 0.7)',
                            'rgba(255, 99, 132, 0.7)',
                            'rgba(75, 192, 192, 0.7)',
                            'rgba(255, 159, 64, 0.7)'
                        ],
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right' },
                        title: { display: true, text: 'Thống kê tiến độ Nhiệm vụ' }
                    }
                }
            });
        }

        // 2. Task by Dept Chart (Stacked Bar)
        const taskDeptCanvas = document.getElementById('tasksDeptChart');
        if (taskDeptCanvas) {
            const deptsMap = {};
            this.departments.forEach(d => {
                deptsMap[d.id] = { name: d.name, s1: 0, s2: 0, s3: 0, s4: 0 };
            });
            filteredTasks.forEach(t => {
                if (t.phong_chu_tri_id && deptsMap[t.phong_chu_tri_id]) {
                    const p = String(t.tien_do_thuc_hien);
                    if (p === "1") deptsMap[t.phong_chu_tri_id].s1++;
                    else if (p === "2") deptsMap[t.phong_chu_tri_id].s2++;
                    else if (p === "3") deptsMap[t.phong_chu_tri_id].s3++;
                    else if (p === "4") deptsMap[t.phong_chu_tri_id].s4++;
                }
            });
            const depts = Object.values(deptsMap).filter(d => d.s1 + d.s2 + d.s3 + d.s4 > 0);

            if (window.tasksDeptChartInstance) window.tasksDeptChartInstance.destroy();
            window.tasksDeptChartInstance = new Chart(taskDeptCanvas, {
                type: 'bar',
                data: {
                    labels: depts.map(d => d.name),
                    datasets: [
                        { label: 'Đang thực hiện - Trong hạn', data: depts.map(d => d.s1), backgroundColor: 'rgba(54, 162, 235, 0.7)' },
                        { label: 'Đang thực hiện - Trễ hạn', data: depts.map(d => d.s2), backgroundColor: 'rgba(255, 99, 132, 0.7)' },
                        { label: 'Hoàn thành - Đúng hạn', data: depts.map(d => d.s3), backgroundColor: 'rgba(75, 192, 192, 0.7)' },
                        { label: 'Hoàn thành - Trễ hạn', data: depts.map(d => d.s4), backgroundColor: 'rgba(255, 159, 64, 0.7)' }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: { stacked: true },
                        y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 } }
                    },
                    plugins: { title: { display: true, text: 'Hiệu suất theo Phòng ban' } }
                }
            });
        }

        // 3. Task by Category (Doughnut)
        const taskCatCanvas = document.getElementById('tasksCategoryChart');
        if (taskCatCanvas) {
            const catMap = {};
            this.taskCategories.forEach(c => catMap[c.id] = { name: c.name, count: 0 });
            filteredTasks.forEach(t => {
                const tType = String(t.taskType);
                if (tType && catMap[tType]) catMap[tType].count++;
            });
            const cats = Object.values(catMap);

            if (window.tasksCatChartInstance) window.tasksCatChartInstance.destroy();
            window.tasksCatChartInstance = new Chart(taskCatCanvas, {
                type: 'doughnut',
                data: {
                    labels: cats.map(c => c.name),
                    datasets: [{
                        data: cats.map(c => c.count),
                        backgroundColor: [
                            'rgba(54, 162, 235, 0.7)', 'rgba(255, 206, 86, 0.7)',
                            'rgba(75, 192, 192, 0.7)', 'rgba(153, 102, 255, 0.7)', 'rgba(255, 159, 64, 0.7)'
                        ]
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'right' }, title: { display: true, text: 'Phân bổ Nguồn chỉ đạo' } }
                }
            });
        }

        // 4. Task by Month (Line)
        const taskMonthCanvas = document.getElementById('tasksMonthChart');
        if (taskMonthCanvas) {
            const monthMap = {};
            filteredTasks.forEach(t => {
                if (t.thang_thuc_hien) {
                    if (!monthMap[t.thang_thuc_hien]) monthMap[t.thang_thuc_hien] = { total: 0, completed: 0 };
                    monthMap[t.thang_thuc_hien].total++;
                    if (String(t.tien_do_thuc_hien) === "3" || String(t.tien_do_thuc_hien) === "4") monthMap[t.thang_thuc_hien].completed++;
                }
            });
            const months = Object.keys(monthMap).sort();
            
            if (window.tasksMonthChartInstance) window.tasksMonthChartInstance.destroy();
            window.tasksMonthChartInstance = new Chart(taskMonthCanvas, {
                type: 'line',
                data: {
                    labels: months.map(m => {
                        const parts = m.split('-');
                        return parts.length === 2 ? `Tháng ${parts[1]}/${parts[0]}` : m;
                    }),
                    datasets: [
                        {
                            label: 'Tổng số nhiệm vụ',
                            data: months.map(m => monthMap[m].total),
                            borderColor: 'rgba(54, 162, 235, 1)',
                            backgroundColor: 'rgba(54, 162, 235, 0.2)',
                            fill: true,
                            tension: 0.3
                        },
                        {
                            label: 'Đã hoàn thành',
                            data: months.map(m => monthMap[m].completed),
                            borderColor: 'rgba(40, 167, 69, 1)',
                            backgroundColor: 'rgba(40, 167, 69, 0.2)',
                            fill: true,
                            tension: 0.3
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } },
                    plugins: { title: { display: true, text: 'Xu hướng theo Tháng' } }
                }
            });
        }
    }

    viewTask(id) {
        const task = this.tasks.find(t => t.id === id);
        if (!task) return;

        const dept = this.departments.find(d => d.id === task.phong_chu_tri_id);
        const formatMonthVN = (m) => m ? 'Tháng ' + m.split('-').reverse().join('/') : '';
        const formatDateVN = (d) => { if (!d) return ''; const dt = new Date(d); return isNaN(dt.getTime()) ? '' : `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`; };
        const formatDateWithRemaining = (dateStr, progress) => {
            if (!dateStr) return '';
            const dt = new Date(dateStr);
            if (isNaN(dt.getTime())) return '';
            let result = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
            
            if (String(progress) === "3" || String(progress) === "4") return result;

            const today = new Date();
            today.setHours(0,0,0,0);
            const deadline = new Date(dt);
            deadline.setHours(0,0,0,0);
            const diffTime = deadline - today;
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            if (diffDays > 0) result += ` <small style="color: #17a2b8; font-weight: bold;">(Còn ${diffDays} ngày)</small>`;
            else if (diffDays === 0) result += ` <small style="color: #ffc107; font-weight: bold;">(Đến hạn hôm nay)</small>`;
            else result += ` <small style="color: #dc3545; font-weight: bold;">(Trễ ${Math.abs(diffDays)} ngày)</small>`;
            
            return result;
        };
        const progressLabels = {
            1: '<span class="badge bg-info">Đang thực hiện - Trong hạn</span>',
            2: '<span class="badge bg-danger">Đang thực hiện - Trễ hạn</span>',
            3: '<span class="badge bg-success">Hoàn thành - Đúng hạn</span>',
            4: '<span class="badge bg-danger">Hoàn thành - Trễ hạn</span>'
        };

        let html = '';
        const type = String(task.taskType);
        
        // Common info
        html += `<div style="background: var(--glass-bg); padding: 15px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <div style="margin-bottom: 10px;"><strong>Tháng thực hiện:</strong> ${formatMonthVN(task.thang_thuc_hien)}</div>
                    <div style="margin-bottom: 10px;"><strong>Phòng chủ trì:</strong> ${dept ? dept.name : 'N/A'}</div>
                    <div style="margin-bottom: 10px;"><strong>Tiến độ:</strong> ${progressLabels[task.tien_do_thuc_hien] || ''}</div>
                 </div>`;

        // Specific fields based on taskType
        html += `<div style="margin-top: 15px;">
                    <table class="data-table" style="width: 100%; text-align: left; border-collapse: collapse;">
                        <tbody>`;

        const addRow = (label, value) => {
            if (value !== undefined && value !== null && value !== '') {
                html += `<tr style="border-bottom: 1px solid var(--border-color);">
                            <td style="padding: 10px; width: 35%; font-weight: bold; vertical-align: top;">${label}</td>
                            <td style="padding: 10px; vertical-align: top;">${value}</td>
                         </tr>`;
            }
        };

        const getDirName = (id) => {
            if (!id) return '';
            const d = this.directors ? this.directors.find(x => x.id === id) : null;
            return d ? d.name : id;
        };

        if (type === "1") {
            addRow('Số phát hành UBND', task.so_phat_hanh);
            addRow('Trích yếu', task.trich_yeu);
            addRow('Nội dung chỉ đạo', task.noi_dung_chi_dao);
            addRow('Người chỉ đạo', getDirName(task.nguoi_chi_dao));
            addRow('Người theo dõi', task.nguoi_theo_doi);
            addRow('Thời hạn hoàn thành', formatDateWithRemaining(task.thoi_han_hoan_thanh, task.tien_do_thuc_hien));
            addRow('Ngày xác nhận HT', formatDateVN(task.ngay_xac_nhan_hoan_thanh));
            addRow('Số VB Sở ban hành', task.so_van_ban_so_phat_hanh);
            addRow('Lý do quá hạn', task.ly_do_qua_han);
        } else if (type === "2") {
            addRow('Nội dung', task.noi_dung);
            addRow('Kết quả thực hiện', task.ket_qua_thuc_hien);
            addRow('Khó khăn/Kiến nghị', task.kho_khan_kien_nghi);
        } else if (type === "3") {
            addRow('Thông báo KL', task.thong_bao_ket_luan);
            addRow('Người chỉ đạo', getDirName(task.nguoi_chi_dao));
            addRow('Thời hạn yêu cầu', formatDateWithRemaining(task.thoi_han_yeu_cau, task.tien_do_thuc_hien));
            addRow('Nội dung', task.noi_dung);
            addRow('Số VB đã tham mưu', task.so_van_ban_da_tham_muu);
        } else {
            addRow('Nội dung nhiệm vụ', task.noi_dung);
        }
        
        // Ghi chú removed
        
        // Custom fields
        const activeCustomFields = this.customFields.filter(f => (String(f.taskType) === String(type) || f.taskType === "ALL") && !f.isSystem);
        if (activeCustomFields.length > 0 && task.custom_attributes) {
            html += `<tr><td colspan="2" style="padding: 15px 10px 5px; color: var(--primary); font-weight: bold; font-size: 1.1em; border-bottom: 1px solid var(--border-color); background-color: rgba(0,0,0,0.02);">Thông tin bổ sung</td></tr>`;
            activeCustomFields.forEach(f => {
                const val = task.custom_attributes[f.fieldName];
                addRow(f.fieldLabel, val);
            });
        }
        
        html += `       </tbody>
                    </table>
                 </div>`;

        document.getElementById('view-task-content').innerHTML = html;
        
        // Setup Action Buttons
        const isAssigned = (this.user.departmentId === task.phong_chu_tri_id);
        const canEdit = this.user.role === 'ADMIN' || isAssigned;
        const canDelete = this.user.role === 'ADMIN';
        
        let actionsHTML = '';
        if (canDelete) {
            actionsHTML += `<button type="button" class="btn-danger" onclick="closeModal('view-task-modal'); window.app.deleteTask('${task.id}')"><i class="fas fa-trash"></i> Xóa</button>`;
        }
        if (canEdit) {
            actionsHTML += `<button type="button" class="btn-info" onclick="closeModal('view-task-modal'); window.app.openTaskModal('${task.id}')"><i class="fas fa-edit"></i> Sửa</button>`;
        }
        actionsHTML += `<button type="button" class="btn-secondary" onclick="closeModal('view-task-modal')">Đóng</button>`;
        
        const actionsDiv = document.getElementById('view-task-actions');
        if (actionsDiv) {
            actionsDiv.innerHTML = actionsHTML;
        }

        document.getElementById('view-task-modal').classList.add('active');
    }

    async openTaskModal(id = null) {
        if (!this.customFields) {
            try {
                const cfRes = await window.API.customFields.getAll();
                this.customFields = cfRes.data;
            } catch(e) { this.customFields = []; }
        }

        document.getElementById('task-form').reset();
        document.getElementById('task-id').value = id ? id : '';
        const modalTitle = document.getElementById('task-modal-title');
        if (modalTitle) {
            modalTitle.innerText = id ? 'Cập nhật Nhiệm vụ' : 'Thêm mới Nhiệm vụ';
        }
        
        let task = null;
        if (id) {
            if (this.tasks) task = this.tasks.find(t => t.id === id);
            if (!task) {
                try {
                    const res = await window.API.tasks.getAll({});
                    task = res.data.find(t => t.id === id);
                } catch(e) {}
            }
        }
        
        let type = "1";
        if (task && task.taskType) {
            type = String(task.taskType);
        } else {
            const fType = document.getElementById('filter-task-type');
            type = (fType && fType.value) ? fType.value : "1";
        }
        
        const container = document.getElementById('task-standard-fields');
        
        const generateProgressSelector = () => `
            <div class="form-group" style="grid-column: span 2;">
                <label style="font-size: 1.1em; color: var(--text-main);"><i class="fas fa-tasks"></i> Tiến độ thực hiện:</label>
                <input type="hidden" id="t-tien_do_thuc_hien" class="user-ctrl" value="1">
                <div class="progress-selector-cards">
                    <div class="progress-card info active" data-val="1" onclick="window.app.selectProgressCard(this)">
                        <i class="fas fa-play-circle"></i>
                        <div><b>Đang thực hiện</b><br><span>Trong hạn</span></div>
                    </div>
                    <div class="progress-card danger" data-val="2" onclick="window.app.selectProgressCard(this)">
                        <i class="fas fa-exclamation-circle"></i>
                        <div><b>Đang thực hiện</b><br><span>Trễ hạn</span></div>
                    </div>
                    <div class="progress-card success" data-val="3" onclick="window.app.selectProgressCard(this)">
                        <i class="fas fa-check-circle"></i>
                        <div><b>Hoàn thành</b><br><span>Đúng hạn</span></div>
                    </div>
                    <div class="progress-card danger" data-val="4" onclick="window.app.selectProgressCard(this)">
                        <i class="fas fa-history"></i>
                        <div><b>Hoàn thành</b><br><span>Trễ hạn</span></div>
                    </div>
                </div>
            </div>
        `;
        
        let deptOptions = '<option value="">Chọn phòng ban...</option>' + this.departments.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
        let directorOptions = '<option value="">Chọn người chỉ đạo...</option>' + (this.directors || []).map(d => `<option value="${d.id}">${d.name}${d.title ? ' - ' + d.title : ''}</option>`).join('');
        
        let dynamicInfoHtml = '';
        let dynamicProgressHtml = '';
        const activeCustomFields = this.customFields.filter(f => (String(f.taskType) === String(type) || f.taskType === "ALL") && !f.isSystem);
        activeCustomFields.forEach(f => {
            let input = '';
            if (f.fieldType === 'text') input = `<input type="text" id="dyn-${f.fieldName}" class="form-control user-ctrl" ${f.isRequired?'required':''}>`;
            if (f.fieldType === 'number') input = `<input type="number" id="dyn-${f.fieldName}" class="form-control user-ctrl" ${f.isRequired?'required':''}>`;
            if (f.fieldType === 'date') input = `<input type="date" id="dyn-${f.fieldName}" class="form-control user-ctrl" ${f.isRequired?'required':''}>`;
            let fieldHtml = `<div class="form-group"><label>${f.fieldLabel}${f.isRequired?' *':''}:</label>${input}</div>`;
            if (f.fieldCategory === 'task_progress') {
                dynamicProgressHtml += fieldHtml;
            } else {
                dynamicInfoHtml += fieldHtml;
            }
        });

        let html = '';
        const adminSectionStart = `<div class="task-section mb-20"><div class="section-header"><i class="fas fa-info-circle"></i> Thông tin nhiệm vụ</div><div style="display: flex; flex-direction: column; gap: 15px;">`;
        const userSectionStart = dynamicInfoHtml + `</div></div><div class="task-section highlight-section with-shadow"><div class="section-header"><i class="fas fa-edit"></i> Báo cáo kết quả / Cập nhật tiến độ</div><div style="display: flex; flex-direction: column; gap: 15px;">`;
        const sectionEnd = dynamicProgressHtml + `</div></div>`;

        if (String(type) === "1") {
            html = adminSectionStart + `
                <div class="form-group"><label>Tháng thực hiện:</label><input type="text" id="t-thang_thuc_hien" class="form-control admin-ctrl month-picker" placeholder="Chọn tháng..." required></div>
                <div class="form-group"><label>Số phát hành UBND:</label><input type="text" id="t-so_phat_hanh" class="form-control admin-ctrl" required></div>
                <div class="form-group"><label>Trích yếu:</label><textarea id="t-trich_yeu" class="form-control admin-ctrl" required rows="2"></textarea></div>
                <div class="form-group"><label>Nội dung chỉ đạo:</label><textarea id="t-noi_dung_chi_dao" class="form-control admin-ctrl" required rows="3"></textarea></div>
                <div class="form-group"><label>Người chỉ đạo:</label><select id="t-nguoi_chi_dao" class="form-select admin-ctrl" required>${directorOptions}</select></div>
                <div class="form-group"><label>Người theo dõi:</label><input type="text" id="t-nguoi_theo_doi" class="form-control admin-ctrl" required></div>
                <div class="form-group"><label>Thời hạn hoàn thành:</label><input type="date" id="t-thoi_han_hoan_thanh" class="form-control admin-ctrl" required></div>
                <div class="form-group"><label>Phòng chủ trì:</label><select id="t-phong_chu_tri_id" class="form-select admin-ctrl" required>${deptOptions}</select></div>
            ` + userSectionStart + `
                ${generateProgressSelector()}
                <div class="form-group"><label>Ngày xác nhận hoàn thành:</label><input type="date" id="t-ngay_xac_nhan_hoan_thanh" class="form-control user-ctrl"></div>
                <div class="form-group"><label>Số VB Sở ban hành:</label><input type="text" id="t-so_van_ban_so_phat_hanh" class="form-control user-ctrl"></div>
                <div class="form-group"><label>Lý do quá hạn (Nếu trễ):</label><textarea id="t-ly_do_qua_han" class="form-control user-ctrl" rows="2"></textarea></div>
            ` + sectionEnd;
        } else if (String(type) === "2") {
            html = adminSectionStart + `
                <div class="form-group"><label>Tháng thực hiện:</label><input type="text" id="t-thang_thuc_hien" class="form-control admin-ctrl month-picker" placeholder="Chọn tháng..." required></div>
                <div class="form-group"><label>Phòng chủ trì:</label><select id="t-phong_chu_tri_id" class="form-select admin-ctrl" required>${deptOptions}</select></div>
                <div class="form-group"><label>Nội dung:</label><textarea id="t-noi_dung" class="form-control admin-ctrl" required rows="3"></textarea></div>
            ` + userSectionStart + `
                ${generateProgressSelector()}
                <div class="form-group"><label>Kết quả thực hiện:</label><textarea id="t-ket_qua_thuc_hien" class="form-control user-ctrl" rows="2"></textarea></div>
                <div class="form-group"><label>Khó khăn/Kiến nghị:</label><textarea id="t-kho_khan_kien_nghi" class="form-control user-ctrl" rows="2"></textarea></div>
            ` + sectionEnd;
        } else if (String(type) === "3") {
            html = adminSectionStart + `
                <div class="form-group"><label>Tháng thực hiện:</label><input type="text" id="t-thang_thuc_hien" class="form-control admin-ctrl month-picker" placeholder="Chọn tháng..." required></div>
                <div class="form-group"><label>Thông báo KL:</label><input type="text" id="t-thong_bao_ket_luan" class="form-control admin-ctrl" required></div>
                <div class="form-group"><label>Người chỉ đạo:</label><select id="t-nguoi_chi_dao" class="form-select admin-ctrl" required>${directorOptions}</select></div>
                <div class="form-group"><label>Thời hạn yêu cầu:</label><input type="date" id="t-thoi_han_yeu_cau" class="form-control admin-ctrl"></div>
                <div class="form-group"><label>Phòng chủ trì:</label><select id="t-phong_chu_tri_id" class="form-select admin-ctrl" required>${deptOptions}</select></div>
                <div class="form-group"><label>Nội dung:</label><textarea id="t-noi_dung" class="form-control admin-ctrl" required rows="3"></textarea></div>
            ` + userSectionStart + `
                ${generateProgressSelector()}
                <div class="form-group"><label>Số VB đã tham mưu:</label><input type="text" id="t-so_van_ban_da_tham_muu" class="form-control user-ctrl"></div>
            ` + sectionEnd;
        } else {
            html = adminSectionStart + `
                <div class="form-group"><label>Tháng thực hiện:</label><input type="text" id="t-thang_thuc_hien" class="form-control admin-ctrl month-picker" placeholder="Chọn tháng..." required></div>
                <div class="form-group"><label>Phòng chủ trì:</label><select id="t-phong_chu_tri_id" class="form-select admin-ctrl" required>${deptOptions}</select></div>
                <div class="form-group"><label>Nội dung nhiệm vụ:</label><textarea id="t-noi_dung" class="form-control admin-ctrl" required rows="3"></textarea></div>
            ` + userSectionStart + `
                ${generateProgressSelector()}
            ` + sectionEnd;
        }
        container.innerHTML = html;
        
        if (!id) {
            setTimeout(() => {
                const cards = document.querySelectorAll('.progress-card');
                cards.forEach(c => c.classList.remove('active'));
                const firstCard = document.querySelector('.progress-card[data-val="1"]');
                if (firstCard) firstCard.classList.add('active');
                const tInput = document.getElementById('t-tien_do_thuc_hien');
                if (tInput) tInput.value = "1";
            }, 50);
        }
        
        // Populate data if edit
        if (id && task) {
            document.getElementById('task-id').value = id;
            
            // Map inputs
            const inputs = container.querySelectorAll('input, select, textarea');
            inputs.forEach(input => {
                const key = input.id.replace('t-', '');
                if (task[key] !== undefined) {
                    if (key === 'thang_thuc_hien' && task[key]) {
                        const parts = task[key].split('-');
                        if (parts.length === 2) {
                            input.value = `${parts[1]}/${parts[0]}`;
                        } else {
                            input.value = task[key];
                        }
                    } else if (input.type === 'date' && task[key]) {
                        input.value = task[key].split('T')[0];
                    } else {
                        input.value = task[key];
                    }
                }
            });
            
            // Sync progress cards UI
            const currentProgress = task['tien_do_thuc_hien'] || 1;
            const cards = container.querySelectorAll('.progress-card');
            cards.forEach(c => c.classList.remove('active'));
            const activeCard = container.querySelector(`.progress-card[data-val="${currentProgress}"]`);
            if (activeCard) activeCard.classList.add('active');
            
            // Map dynamic inputs
            if (task.custom_attributes) {
                activeCustomFields.forEach(f => {
                    const val = task.custom_attributes[f.fieldName];
                    if (val !== undefined) {
                        const dynEl = document.getElementById(`dyn-${f.fieldName}`);
                        if (dynEl) dynEl.value = val;
                    }
                });
            }
        }
        
        this.initMonthPickers();

        // Authorization
        const isAdmin = this.user.role === 'ADMIN';
        const isAssigned = task ? (this.user.departmentId === task.phong_chu_tri_id) : true;
        
        const btnSave = document.getElementById('btn-save-task');
        
        if (isAdmin) {
            // Admin can edit everything
            container.querySelectorAll('.admin-ctrl, .user-ctrl').forEach(el => el.disabled = false);
            btnSave.style.display = 'inline-block';
        } else {
            if (isAssigned && task) {
                // Dept can only edit user-ctrl (progress/results)
                container.querySelectorAll('.admin-ctrl').forEach(el => el.disabled = true);
                container.querySelectorAll('.user-ctrl').forEach(el => el.disabled = false);
                btnSave.style.display = 'inline-block';
            } else if (isAssigned && !task) {
                // Dept cannot create new task
                btnSave.style.display = 'none';
            } else {
                // Read only
                container.querySelectorAll('input, select, textarea').forEach(el => el.disabled = true);
                const cardsContainer = container.querySelector('.progress-selector-cards');
                if (cardsContainer) cardsContainer.classList.add('disabled');
                btnSave.style.display = 'none';
            }
        }
        
        document.getElementById('task-modal').classList.add('active');
    }

    selectProgressCard(el) {
        // Only allow clicking if not disabled
        if (el.parentElement.classList.contains('disabled')) return;
        
        const val = el.getAttribute('data-val');
        document.getElementById('t-tien_do_thuc_hien').value = val;
        
        // Remove active from all cards
        const cards = el.parentElement.querySelectorAll('.progress-card');
        cards.forEach(c => c.classList.remove('active'));
        
        // Add active to selected
        el.classList.add('active');
    }

    async saveTask() {
        const id = document.getElementById('task-id').value;
        const type = document.getElementById('filter-task-type').value || "1";
        
        const container = document.getElementById('task-standard-fields');
        
        const data = { taskType: type };
        
        // Only collect enabled fields (or all fields if Admin, but disabled fields are not submitted easily so manual collection)
        container.querySelectorAll('input, select, textarea').forEach(input => {
            const key = input.id.replace('t-', '');
            // even if disabled, we might want to send it? No, backend will ignore fields not allowed for Dept.
            if (input.value) data[key] = input.value;
        });
        
        const custom_attributes = {};
        const activeCustomFields = this.customFields.filter(f => (String(f.taskType) === String(type) || f.taskType === "ALL") && !f.isSystem);
        activeCustomFields.forEach(f => {
            const dynEl = document.getElementById(`dyn-${f.fieldName}`);
            if (dynEl && dynEl.value) {
                custom_attributes[f.fieldName] = dynEl.value;
            }
        });
        data.custom_attributes = JSON.stringify(custom_attributes);
        
        try {
            if (id) {
                await window.API.tasks.update(id, data);
            } else {
                await window.API.tasks.create(data);
            }
            this.showToast('Lưu nhiệm vụ thành công');
            document.getElementById('task-modal').classList.remove('active');
            await this.loadTasks();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Lỗi lưu nhiệm vụ', 'error');
        }
    }

    async deleteTask(id) {
        if (!confirm('Bạn có chắc muốn xóa nhiệm vụ này?')) return;
        try {
            await window.API.tasks.delete(id);
            this.showToast('Xóa nhiệm vụ thành công');
            await this.loadTasks();
        } catch(e) {
            this.showToast('Lỗi khi xóa', 'error');
        }
    }

    exportTasks() {
        const type = document.getElementById('filter-task-type').value || 1;
        const month = document.getElementById('filter-task-month')?.value || '';
        const deptId = document.getElementById('filter-task-dept')?.value || '';
        const progress = document.getElementById('filter-task-progress')?.value || '';
        const search = document.getElementById('filter-task-search')?.value?.toLowerCase() || '';
        
        window.API.tasks.export(type, { month, deptId, progress, search });
    }

    toggleTaskSelectAll(source) {
        const checkboxes = document.querySelectorAll('.task-checkbox');
        checkboxes.forEach(cb => {
            cb.checked = source.checked;
        });
        this.updateBulkDeleteCount();
    }

    updateBulkDeleteCount() {
        const checkboxes = document.querySelectorAll('.task-checkbox:checked');
        const countSpan = document.getElementById('bulk-delete-count');
        const btn = document.getElementById('btn-bulk-delete-tasks');
        
        if (countSpan && btn) {
            countSpan.innerText = checkboxes.length;
            if (checkboxes.length > 0) {
                btn.style.display = 'inline-block';
            } else {
                btn.style.display = 'none';
            }
        }
        
        const selectAll = document.getElementById('task-select-all');
        const allCheckboxes = document.querySelectorAll('.task-checkbox');
        if (selectAll && allCheckboxes.length > 0) {
            selectAll.checked = (checkboxes.length === allCheckboxes.length);
        }
    }

    async bulkDeleteTasks() {
        const checkboxes = document.querySelectorAll('.task-checkbox:checked');
        if (checkboxes.length === 0) return;
        
        if (!confirm(`Bạn có chắc chắn muốn xóa ${checkboxes.length} nhiệm vụ đã chọn không?`)) return;
        
        const ids = Array.from(checkboxes).map(cb => cb.value);
        try {
            const token = localStorage.getItem('token');
            const res = await fetch(`/api/tasks/bulk-delete`, {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ ids })
            });
            if (res.ok) {
                const data = await res.json();
                this.showToast(data.message, 'success');
                this.updateBulkDeleteCount(); // Reset button visibility
                this.loadTasks();
            } else {
                const err = await res.json();
                this.showToast(err.error || 'Xóa hàng loạt thất bại', 'error');
            }
        } catch (e) { console.error(e); this.showToast('Lỗi mạng khi xóa hàng loạt', 'error'); }
    }

    // --- TASK CATEGORIES ---

    populateTaskCategoryDropdowns() {
        const options = this.taskCategories.map(tc => {
            const name = tc.isLocked ? `${tc.name} (Đã khóa)` : tc.name;
            return `<option value="${tc.id}">${name}</option>`;
        }).join('');
        const filterSelect = document.getElementById('filter-task-type');
        const cfSelect = document.getElementById('cf-task-type');
        
        if (filterSelect) {
            const currentVal = filterSelect.value;
            filterSelect.innerHTML = options;
            if (currentVal && this.taskCategories.find(c => c.id == currentVal)) {
                filterSelect.value = currentVal;
            }
        }
        if (cfSelect) {
            cfSelect.innerHTML = options;
        }
    }

    renderTaskCategoriesTable() {
        const tbody = document.getElementById('task-categories-tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        
        this.taskCategories.forEach(tc => {
            const isSystem = (tc.id === "1" || tc.id === "2" || tc.id === "3");
            const isLocked = tc.isLocked || false;
            const statusBadge = isLocked ? '<span class="badge badge-danger" style="background: #e74c3c; padding: 4px 8px; border-radius: 4px; color: white; font-size: 0.8rem;">Đã khóa</span>' : '<span class="badge badge-success" style="background: #2ecc71; padding: 4px 8px; border-radius: 4px; color: white; font-size: 0.8rem;">Hoạt động</span>';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${tc.id}</td>
                <td class="font-bold">${tc.name}</td>
                <td>${statusBadge}</td>
                <td>
                    <button class="btn-info btn-sm" onclick="window.app.openTaskCategoryModal('${tc.id}')" title="Chỉnh sửa"><i class="fas fa-edit"></i></button>
                    <button class="btn-${isLocked ? 'success' : 'warning'} btn-sm" onclick="window.app.toggleTaskCategoryLock('${tc.id}')" title="${isLocked ? 'Mở khóa' : 'Khóa'}"><i class="fas fa-${isLocked ? 'lock-open' : 'lock'}"></i></button>
                    ${!isSystem ? `<button class="btn-danger btn-sm" onclick="window.app.deleteTaskCategory('${tc.id}')" title="Xóa"><i class="fas fa-trash"></i></button>` : ''}
                </td>
            `;
            tbody.appendChild(tr);
        });
    }

    openTaskCategoryModal(id = null) {
        document.getElementById('task-category-form').reset();
        document.getElementById('tc-id').value = id ? id : '';
        const modalTitle = document.getElementById('task-category-modal-title');
        if (modalTitle) {
            modalTitle.innerText = id ? 'Cập nhật Loại Nhiệm vụ' : 'Tạo Loại Nhiệm vụ Mới';
        }
        
        if (id) {
            const cat = this.taskCategories.find(c => c.id === id);
            if (cat) {
                document.getElementById('tc-name').value = cat.name;
            }
        }
        
        document.getElementById('task-category-modal').classList.add('active');
    }

    async saveTaskCategory() {
        const id = document.getElementById('tc-id').value;
        const name = document.getElementById('tc-name').value;
        
        try {
            if (id) {
                await window.API.taskCategories.update(id, { name });
                this.showToast('Cập nhật thành công');
            } else {
                await window.API.taskCategories.create({ name });
                this.showToast('Tạo thành công');
            }
            document.getElementById('task-category-modal').classList.remove('active');
            await this.loadInitialData(); // this also repopulates dropdowns
            this.renderTaskCategoriesTable();
            if (document.getElementById('section-tasks').classList.contains('active')) {
                await this.loadTasks(); // refresh table if they are on tasks
            }
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async toggleTaskCategoryLock(id) {
        try {
            if (!confirm('Bạn có chắc chắn muốn thay đổi trạng thái khóa của loại nhiệm vụ này?')) return;
            await window.API.taskCategories.toggleLock(id);
            this.showToast('Cập nhật trạng thái thành công');
            await this.loadInitialData();
            this.renderTaskCategoriesTable();
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Có lỗi xảy ra', 'error');
        }
    }

    async deleteTaskCategory(id) {
        if (!confirm('Bạn có chắc muốn xóa loại nhiệm vụ này? Toàn bộ nhiệm vụ và cấu hình trường động của nó sẽ bị xóa!')) return;
        try {
            await window.API.taskCategories.delete(id);
            this.showToast('Đã xóa');
            await this.loadInitialData();
            this.renderTaskCategoriesTable();
            if (document.getElementById('section-tasks').classList.contains('active')) {
                await this.loadTasks(); 
            }
        } catch (e) {
            this.showToast((e.response && e.response.data && (e.response.data.error || e.response.data.detail)) || 'Không thể xóa', 'error');
        }
    }

    toggleElement(elementId, btnElement) {
        const el = document.getElementById(elementId);
        if (!el) return;
        
        if (el.style.display === 'none' || el.classList.contains('hidden-chart')) {
            el.style.display = 'block';
            el.classList.remove('hidden-chart');
            if (btnElement) {
                btnElement.innerHTML = '<i class="fas fa-chevron-up"></i> <span>Thu gọn</span>';
            }
        } else {
            el.style.display = 'none';
            el.classList.add('hidden-chart');
            if (btnElement) {
                btnElement.innerHTML = '<i class="fas fa-chevron-down"></i> <span>Mở rộng</span>';
            }
        }
    }

    async backupData() {
        if (!confirm('Hệ thống sẽ tiến hành đóng gói toàn bộ dữ liệu thành một bản sao lưu mới trên server. Bạn có chắc chắn muốn tiếp tục?')) return;
        this.showToast('Đang tạo bản sao lưu, vui lòng đợi...', 'info');
        try {
            const token = localStorage.getItem('token');
            const response = await fetch('/api/settings/backup', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });
            
            if (!response.ok) throw new Error('Không thể tạo bản sao lưu');
            
            const data = await response.json();
            this.showToast(data.detail || 'Tạo bản sao lưu thành công!', 'success');
            
            this.loadAutoBackups();
        } catch (error) {
            console.error(error);
            this.showToast('Có lỗi xảy ra khi tạo sao lưu dữ liệu.', 'error');
        }
    }
    toggleAIChat(mode = 'task') {
        const chatWindow = document.getElementById('ai-chat-window');
        const chatTitle = document.getElementById('ai-chat-title');
        
        if (mode) {
            this.aiChatMode = mode;
            if (chatTitle) {
                chatTitle.innerHTML = mode === 'report' ? '<i class="fas fa-sparkles"></i> Trợ lý AI Báo cáo' : '<i class="fas fa-sparkles"></i> Trợ lý AI Nhiệm vụ';
            }
            const greetingMsg = document.getElementById('ai-greeting-msg');
            const chatInput = document.getElementById('ai-chat-input');
            if (greetingMsg) {
                greetingMsg.innerHTML = mode === 'report' 
                    ? 'Xin chào! Tôi là Trợ lý AI của hệ thống Quản lý Báo cáo. Bạn cần hỏi gì về số liệu, tiến độ báo cáo?' 
                    : 'Xin chào! Tôi là Trợ lý AI của hệ thống Quản lý Nhiệm vụ. Bạn cần hỏi gì về số liệu, tiến độ nhiệm vụ?';
            }
            if (chatInput) {
                chatInput.placeholder = mode === 'report' ? 'Hỏi gì đó về báo cáo...' : 'Hỏi gì đó về nhiệm vụ...';
            }
        }
        
        if (chatWindow.classList.contains('hidden') && mode) {
            chatWindow.classList.remove('hidden');
            setTimeout(() => {
                document.getElementById('ai-chat-input').focus();
            }, 100);
        } else if (!mode || !chatWindow.classList.contains('hidden')) {
            chatWindow.classList.add('hidden');
        }
    }

    async sendAIChat() {
        const input = document.getElementById('ai-chat-input');
        const message = input.value.trim();
        if (!message) return;

        const messagesContainer = document.getElementById('ai-chat-messages');

        // Add user message
        const userMsg = document.createElement('div');
        userMsg.className = 'user-message';
        userMsg.innerText = message;
        messagesContainer.appendChild(userMsg);

        // Clear input
        input.value = '';

        // Add loading indicator
        const loadingMsg = document.createElement('div');
        loadingMsg.className = 'ai-loading';
        loadingMsg.innerHTML = '<i class="fas fa-spinner fa-spin"></i> AI đang phân tích dữ liệu...';
        messagesContainer.appendChild(loadingMsg);
        
        messagesContainer.scrollTop = messagesContainer.scrollHeight;

        try {
            let res;
            if (this.aiChatMode === 'report') {
                const cycleId = document.getElementById('synthesize-cycle-select').value || (document.getElementById('filter-cycle') ? document.getElementById('filter-cycle').value : '');
                const deptId = document.getElementById('filter-dept') ? document.getElementById('filter-dept').value : '';
                res = await window.API.ai.chatReport({ message, cycleId, deptId });
            } else {
                res = await window.API.ai.chat({ message });
            }
            loadingMsg.remove();

            const aiMsg = document.createElement('div');
            aiMsg.className = 'ai-message';
            // Parse simple markdown
            let formattedResponse = res.data.response
                .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                .replace(/\*(.*?)\*/g, '<em>$1</em>')
                .replace(/\n/g, '<br>');
            aiMsg.innerHTML = formattedResponse;
            messagesContainer.appendChild(aiMsg);
        } catch (e) {
            loadingMsg.remove();
            const errorMsg = document.createElement('div');
            errorMsg.className = 'ai-message system-msg';
            errorMsg.style.color = 'var(--danger)';
            errorMsg.innerText = 'Lỗi: ' + ((e.response && e.response.data && e.response.data.detail) || 'Không thể kết nối đến AI');
            messagesContainer.appendChild(errorMsg);
        }
        
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    // --- Document Management Methods ---
    async loadDocuments() {
        try {
            const res = await window.API.documents.getAll();
            this.documents = res.data;
            this.populateDocumentAgencies();
            this.renderDocuments();
        } catch (err) {
            this.showToast('Lỗi khi tải danh sách tài liệu', 'error');
        }
    }

    populateDocumentAgencies() {
        const agencySelect = document.getElementById('filter-doc-agency');
        if (!agencySelect) return;
        
        const currentVal = agencySelect.value;
        const agencies = [...new Set(this.documents.map(d => d.agency).filter(Boolean))];
        agencies.sort();
        
        let html = '<option value="">-- Tất cả cơ quan ban hành --</option>';
        agencies.forEach(a => {
            html += `<option value="${a}">${a}</option>`;
        });
        
        agencySelect.innerHTML = html;
        if (agencies.includes(currentVal)) {
            agencySelect.value = currentVal;
        }
    }

    renderDocuments() {
        const tbody = document.getElementById('documents-table-body');
        if (!tbody) return;

        let docs = this.documents || [];
        
        const searchInput = document.getElementById('search-document');
        const query = searchInput && searchInput.value ? searchInput.value.toLowerCase() : '';
        
        const agencySelect = document.getElementById('filter-doc-agency');
        const agencyFilter = agencySelect && agencySelect.value ? agencySelect.value : '';
        
        const dateFromInput = document.getElementById('filter-doc-date-from');
        const dateFrom = dateFromInput && dateFromInput.value ? new Date(dateFromInput.value) : null;
        if (dateFrom) dateFrom.setHours(0, 0, 0, 0);
        
        const dateToInput = document.getElementById('filter-doc-date-to');
        const dateTo = dateToInput && dateToInput.value ? new Date(dateToInput.value) : null;
        if (dateTo) dateTo.setHours(23, 59, 59, 999);
        
        docs = docs.filter(doc => {
            if (query) {
                const matchSearch = 
                    (doc.doc_number && doc.doc_number.toLowerCase().includes(query)) ||
                    (doc.agency && doc.agency.toLowerCase().includes(query)) ||
                    (doc.excerpt && doc.excerpt.toLowerCase().includes(query)) ||
                    (doc.original_name && doc.original_name.toLowerCase().includes(query));
                if (!matchSearch) return false;
            }
            
            if (agencyFilter && doc.agency !== agencyFilter) {
                return false;
            }
            
            if (dateFrom || dateTo) {
                const docDate = new Date(doc.uploaded_at);
                if (dateFrom && docDate < dateFrom) return false;
                if (dateTo && docDate > dateTo) return false;
            }
            
            return true;
        });

        if (docs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Không tìm thấy tài liệu nào</td></tr>';
            return;
        }

        tbody.innerHTML = docs.map(doc => {
            const dateStr = new Date(doc.uploaded_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
            const canDelete = this.user.role === 'ADMIN' || this.user.id === doc.uploaded_by;
            
            let fileInfo = '';
            if (doc.external_link) {
                fileInfo = `<a href="${doc.external_link}" target="_blank" style="display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; background: rgba(59, 130, 246, 0.1); color: var(--info); border-radius: 20px; text-decoration: none; font-weight: 500; font-size: 0.85em; transition: all 0.3s ease; border: 1px solid rgba(59, 130, 246, 0.2);" onmouseover="this.style.background='rgba(59, 130, 246, 0.2)'; this.style.transform='translateY(-1px)';" onmouseout="this.style.background='rgba(59, 130, 246, 0.1)'; this.style.transform='none';"><i class="fas fa-external-link-alt"></i> Mở liên kết</a>`;
            } else if (doc.original_name) {
                const sizeKB = doc.size ? (doc.size / 1024).toFixed(2) + ' KB' : '';
                fileInfo = `
                    <div style="font-weight: 500; color: var(--primary);">
                        <i class="fas fa-file-alt" style="margin-right: 8px;"></i>${doc.original_name}<br>
                        <small style="color: var(--text-light);">${sizeKB}</small>
                    </div>`;
            }

            const initial = doc.uploaded_by_name ? doc.uploaded_by_name.charAt(0).toUpperCase() : 'U';

            return `
                <tr style="transition: all 0.2s ease; border-bottom: 1px solid rgba(0,0,0,0.05);" onmouseover="this.style.backgroundColor='rgba(0,0,0,0.02)'" onmouseout="this.style.backgroundColor='transparent'">
                    <td style="font-weight: 600; color: var(--primary);"><div style="display: inline-block; padding: 4px 8px; background: rgba(34, 90, 160, 0.08); border-radius: 6px;">${doc.doc_number || '-'}</div></td>
                    <td>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(16, 185, 129, 0.1); color: var(--secondary); display: flex; align-items: center; justify-content: center;"><i class="fas fa-building"></i></div>
                            <span style="font-weight: 500;">${doc.agency || '-'}</span>
                        </div>
                    </td>
                    <td>
                        <div title="${doc.excerpt || ''}" style="max-width: 250px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; line-height: 1.4;">
                            ${doc.excerpt || '-'}
                        </div>
                    </td>
                    <td>${fileInfo}</td>
                    <td>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <div style="width: 32px; height: 32px; border-radius: 50%; background: linear-gradient(135deg, var(--primary), var(--info)); color: white; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600; box-shadow: 0 2px 5px rgba(0,0,0,0.1);">${initial}</div>
                            <span style="font-weight: 500; font-size: 0.95em;">${doc.uploaded_by_name}</span>
                        </div>
                    </td>
                    <td>
                        <div style="display: inline-flex; align-items: center; gap: 6px; color: var(--text-light); font-size: 0.9em; padding: 4px 8px; background: rgba(0,0,0,0.03); border-radius: 6px;">
                            <i class="far fa-clock"></i> ${dateStr}
                        </div>
                    </td>
                    <td class="text-center" style="white-space: nowrap;">
                        <div style="display: flex; gap: 6px; justify-content: center;">
                            <button class="btn-info btn-sm" title="Xem trước" onclick="window.app.previewDocument('${doc.id}')" style="border-radius: 8px; width: 32px; height: 32px; padding: 0; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'"><i class="fas fa-eye"></i></button>
                            ${doc.file_path ? `<button class="btn-success btn-sm" title="Tải xuống" onclick="window.app.downloadDocument('${doc.id}')" style="border-radius: 8px; width: 32px; height: 32px; padding: 0; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'"><i class="fas fa-download"></i></button>` : ''}
                            ${canDelete ? `<button class="btn-warning btn-sm" title="Sửa tài liệu" onclick="window.app.editDocument('${doc.id}')" style="border-radius: 8px; width: 32px; height: 32px; padding: 0; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'"><i class="fas fa-edit"></i></button>` : ''}
                            ${canDelete ? `<button class="btn-danger btn-sm" title="Xóa tài liệu" onclick="window.app.deleteDocument('${doc.id}')" style="border-radius: 8px; width: 32px; height: 32px; padding: 0; display: inline-flex; align-items: center; justify-content: center; transition: all 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'"><i class="fas fa-trash"></i></button>` : ''}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    openDocumentModal() {
        document.getElementById('document-form').reset();
        document.getElementById('doc-id').value = '';
        document.getElementById('doc-file-name').innerText = 'Kéo thả hoặc nhấn để chọn file';
        document.getElementById('document-modal-title').innerText = 'Tải lên Tài liệu mới';
        document.getElementById('document-modal-submit').innerHTML = '<i class="fas fa-upload"></i> Tải lên';
        document.getElementById('document-modal').classList.add('active');
    }

    editDocument(id) {
        const doc = this.documents.find(d => d.id === id);
        if (!doc) return;

        document.getElementById('document-form').reset();
        document.getElementById('doc-id').value = doc.id;
        document.getElementById('doc-number').value = doc.doc_number || '';
        document.getElementById('doc-agency').value = doc.agency || '';
        document.getElementById('doc-excerpt').value = doc.excerpt || '';
        document.getElementById('doc-external-link').value = doc.external_link || '';
        document.getElementById('doc-file-name').innerText = doc.original_name
            ? `File hiện tại: ${doc.original_name} (chọn file mới để thay thế)`
            : 'Kéo thả hoặc nhấn để chọn file';

        document.getElementById('document-modal-title').innerText = 'Cập nhật Tài liệu';
        document.getElementById('document-modal-submit').innerHTML = '<i class="fas fa-save"></i> Cập nhật';
        document.getElementById('document-modal').classList.add('active');
    }

    async saveDocument() {
        const docId = document.getElementById('doc-id').value;
        
        const docNumber = document.getElementById('doc-number').value;
        const agency = document.getElementById('doc-agency').value;
        const excerpt = document.getElementById('doc-excerpt').value;
        const externalLink = document.getElementById('doc-external-link').value;
        
        // Cho phép tải lên file hoặc nhập link – ít nhất một trong hai
        const fileInput = document.getElementById('doc-file');
        const hasFile = fileInput && fileInput.files && fileInput.files.length > 0;
        if (!externalLink && !hasFile && !docId) {
            this.showToast('Vui lòng chọn file hoặc nhập link tài liệu', 'error');
            return;
        }

        const formData = new FormData();
        formData.append('doc_number', docNumber);
        formData.append('agency', agency);
        formData.append('excerpt', excerpt);
        formData.append('external_link', externalLink);
        const fileInput2 = document.getElementById('doc-file');
        if (fileInput2 && fileInput2.files && fileInput2.files.length > 0) {
            formData.append('file', fileInput2.files[0]);
        }

        try {
            if (docId) {
                await window.API.documents.update(docId, formData);
                this.showToast('Cập nhật tài liệu thành công', 'success');
            } else {
                await window.API.documents.upload(formData);
                this.showToast('Tải lên tài liệu thành công', 'success');
            }
            
            document.getElementById('document-modal').classList.remove('active');
            document.getElementById('document-form').reset();
            await this.loadDocuments();
        } catch (err) {
            this.showToast((err.response && err.response.data && err.response.data.detail) || 'Lỗi khi lưu tài liệu', 'error');
        }
    }

    async previewDocument(id) {
        const doc = this.documents.find(d => d.id === id);
        if (!doc) return;

        let previewUrl = '';
        if (doc.external_link) {
            previewUrl = doc.external_link;
            if (previewUrl.includes('drive.google.com/file/d/')) {
                previewUrl = previewUrl.replace(/\/view.*?$/, '/preview');
            }
        } else if (doc.file_path) {
            // Với file không xem được trong iframe → dùng download async (không lộ token trên URL)
            const previewableExts = /\.(pdf|jpg|jpeg|png|gif|txt)$/i;
            if (doc.original_name && previewableExts.test(doc.original_name)) {
                // Build URL thông qua download blob để lấy URL tạm
                try {
                    this.showToast('Đang tải file để xem trước...', 'info');
                    const token = localStorage.getItem('token');
                    const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
                    const resp = await fetch(`/api/documents/${doc.id}/download`, { headers, credentials: 'same-origin' });
                    if (!resp.ok) throw new Error('Không thể tải file');
                    const blob = await resp.blob();
                    previewUrl = URL.createObjectURL(blob);
                    // Tự thu hồi sau 5 phút
                    setTimeout(() => URL.revokeObjectURL(previewUrl), 300000);
                } catch (e) {
                    this.showToast('Không thể xem trước file này', 'error');
                    return;
                }
            } else {
                this.showToast('Định dạng này không hỗ trợ xem trước. Nhấn nút tải xuống để lưu file.', 'info');
                return;
            }
        } else {
            this.showToast('Không có dữ liệu file để xem', 'error');
            return;
        }

        document.getElementById('document-preview-iframe').src = previewUrl;
        document.getElementById('document-preview-modal').classList.add('active');
    }

    async downloadDocument(id) {
        const doc = this.documents.find(d => d.id === id);
        if (!doc) return;
        try {
            this.showToast('Đang chuẩn bị tải xuống...', 'info');
            await window.API.documents.download(id);
        } catch (err) {
            this.showToast((err.response && err.response.data && err.response.data.detail) || 'Lỗi khi tải xuống tài liệu', 'error');
        }
    }

    async deleteDocument(id) {
        if (!confirm('Bạn có chắc chắn muốn xóa tài liệu này?')) return;
        try {
            await window.API.documents.delete(id);
            this.showToast('Xóa tài liệu thành công', 'success');
            await this.loadDocuments();
        } catch (err) {
            this.showToast((err.response && err.response.data && err.response.data.detail) || 'Lỗi khi xóa tài liệu', 'error');
        }
    }
    async loadAuditLogs(page = 1) {
        if (!this.user || this.user.role !== 'ADMIN') return;
        const actionFilter = document.getElementById('audit-log-action-filter').value;
        try {
            const res = await window.API.auditLogs.getAll({ page, limit: 20, action: actionFilter });
            this.renderAuditLogs(res.data);
        } catch (e) {
            console.error(e);
            this.showToast('Không thể tải lịch sử hệ thống', 'error');
        }
    }

    renderAuditLogs(data) {
        const tbody = document.getElementById('audit-logs-list');
        tbody.innerHTML = '';
        if (data.data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align: center;">Không có dữ liệu lịch sử.</td></tr>';
        } else {
            data.data.forEach(log => {
                const tr = document.createElement('tr');
                const date = new Date(log.timestamp).toLocaleString('vi-VN');
                const actionColor = log.action === 'LOGIN' ? 'bg-success' : log.action === 'DELETE' ? 'bg-danger' : log.action === 'CREATE' ? 'bg-info' : 'bg-warning';
                tr.innerHTML = `
                    <td>${date}</td>
                    <td><span class="badge bg-secondary">${log.username}</span><br><small>${log.userFullName}</small></td>
                    <td><span class="badge ${actionColor}">${log.action}</span></td>
                    <td>${log.description}</td>
                `;
                tbody.appendChild(tr);
            });
        }
        
        const pagination = document.getElementById('audit-logs-pagination');
        pagination.innerHTML = '';
        const totalPages = Math.ceil(data.total / data.limit);
        if (totalPages > 1) {
            for (let i = 1; i <= totalPages; i++) {
                const btn = document.createElement('button');
                btn.className = `btn-sm ${i === data.page ? 'btn-primary' : 'btn-secondary'}`;
                btn.innerText = i;
                btn.onclick = () => this.loadAuditLogs(i);
                pagination.appendChild(btn);
            }
        }
    }
}

window.exportReport = function(format) {
    const cycleId = document.getElementById('export-cycle-select').value;
    if (!cycleId) {
        window.app.showToast('Vui lòng chọn chu kỳ để xuất báo cáo', 'error');
        return;
    }
    window.API.reports.export(cycleId, format);
}

window.closeModal = function(id) {
    document.getElementById(id).classList.remove('active');
}

// Initialize
window.app = new App();
