'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '../../../lib/firebase';
import { collection, getDocs, addDoc, deleteDoc, doc, setDoc, updateDoc, query, where, getDoc } from 'firebase/firestore';
import toast, { Toaster } from 'react-hot-toast';

export default function ActivitiesPage() {
    const router = useRouter();
    const [activities, setActivities] = useState([]);
    const [years, setYears] = useState([]);
    const [semestersByYear, setSemestersByYear] = useState({});
    const [teachers, setTeachers] = useState([]);
    
    // Form States (สร้างใหม่)
    const [name, setName] = useState('');
    const [academicYear, setAcademicYear] = useState('');
    const [semester, setSemester] = useState('');
    const [minPercent, setMinPercent] = useState(80);
    const [lateAsAbsent, setLateAsAbsent] = useState(true);
    const [activityType, setActivityType] = useState('main');
    const [responsibleEmail, setResponsibleEmail] = useState('');
    const [checkAllClassrooms, setCheckAllClassrooms] = useState(false);

    // Edit Modal States (แก้ไขเกณฑ์รายกิจกรรม)
    const [editingActivity, setEditingActivity] = useState(null);
    const [editName, setEditName] = useState('');
    const [editType, setEditType] = useState('main');
    const [editMinPercent, setEditMinPercent] = useState(80);
    const [editLateAsAbsent, setEditLateAsAbsent] = useState(true);
    const [editResponsibleEmail, setEditResponsibleEmail] = useState('');
    const [editCheckAllClassrooms, setEditCheckAllClassrooms] = useState(false);
    const [isSavingEdit, setIsSavingEdit] = useState(false);

    useEffect(() => {
        fetchTeachersOnce();
    }, []);

    useEffect(() => {
        fetchSettingsAndActivities();
    }, [academicYear, semester]);

    const fetchTeachersOnce = async () => {
        try {
            const usersSnap = await getDocs(collection(db, "users"));
            const list = usersSnap.docs
                .map(d => {
                    const u = d.data();
                    return {
                        id: d.id,
                        name: u.name || u.displayName || u.fullName || u.email || d.id,
                        email: (u.email || '').trim().toLowerCase(),
                        role: u.role || ''
                    };
                })
                .filter(u => u.email)
                .sort((a, b) => a.name.localeCompare(b.name, 'th'));
            setTeachers(list);
        } catch (err) {
            console.warn("Teachers fetch skipped:", err);
        }
    };

    const getTeacherLabel = (email) => {
        if (!email) return '';
        const found = teachers.find(t => t.email === String(email).trim().toLowerCase());
        return found ? `${found.name} (${found.email})` : email;
    };

    const fetchSettingsAndActivities = async () => {
        try {
            const configSnap = await getDoc(doc(db, "system_settings", "main_config"));
            if (configSnap.exists()) {
                const data = configSnap.data();
                const yList = data.academicYears || [];
                setYears(yList);
                setSemestersByYear(data.semestersByYear || {});
                
                if (!academicYear && yList.length > 0) {
                    setAcademicYear(yList[0]);
                }
            }
        } catch (err) {
            console.warn("Config fetch skipped:", err);
        }

        if (academicYear && semester) {
            try {
                const q = query(
                    collection(db, "activities"), 
                    where("academicYear", "==", academicYear), 
                    where("semester", "==", semester)
                );
                const snap = await getDocs(q);
                const list = snap.docs.map((d) => {
                    const actData = d.data();
                    return {
                        id: d.id,
                        ...actData,
                        minPercent: actData.minPercent ?? (actData.activityType === 'sub' ? 100 : 80),
                        lateAsAbsent: actData.lateAsAbsent ?? true,
                        responsibleEmail: actData.responsibleEmail || '',
                        checkAllClassrooms: actData.checkAllClassrooms ?? false
                    };
                });
                setActivities(list);
            } catch (err) {
                console.warn("Activities fetch skipped:", err);
                setActivities([]);
            }
        } else {
            setActivities([]);
        }
    };

    const handleYearChange = (selectedYear) => {
        setAcademicYear(selectedYear);
        const availableSems = semestersByYear[selectedYear] || [];
        if (availableSems.length > 0) {
            setSemester(availableSems[0]);
        } else {
            setSemester('');
        }
    };

    const handleNewTypeChange = (newType) => {
        setActivityType(newType);
        setMinPercent(newType === 'sub' ? 100 : 80);
    };

    const handleAdd = async () => {
        if (!name.trim() || !academicYear || !semester) return toast.error("กรุณากรอกข้อมูลให้ครบ");
        
        try {
            const numericPercent = Number(minPercent);
            const cleanedEmail = responsibleEmail.trim().toLowerCase();
            const activityRef = await addDoc(collection(db, "activities"), { 
                activityName: name.trim(), 
                academicYear, 
                semester,
                activityType,
                minPercent: numericPercent,
                lateAsAbsent,
                responsibleEmail: cleanedEmail,
                checkAllClassrooms: Boolean(checkAllClassrooms)
            });
            
            await setDoc(doc(db, "evaluation_rules", activityRef.id), {
                minPercent: numericPercent,
                lateAsAbsent,
                leaveRatio: 0.5,
                activityType
            });

            setName('');
            setActivityType('main');
            setMinPercent(80);
            setResponsibleEmail('');
            setCheckAllClassrooms(false);
            fetchSettingsAndActivities();
            toast.success("บันทึกกิจกรรมเรียบร้อย");
        } catch (error) {
            toast.error("เกิดข้อผิดพลาดในการบันทึก");
        }
    };

    const openEditModal = (activity) => {
        setEditingActivity(activity);
        setEditName(activity.activityName || '');
        setEditType(activity.activityType || 'main');
        setEditMinPercent(activity.minPercent ?? (activity.activityType === 'sub' ? 100 : 80));
        setEditLateAsAbsent(activity.lateAsAbsent ?? true);
        setEditResponsibleEmail((activity.responsibleEmail || '').trim().toLowerCase());
        setEditCheckAllClassrooms(Boolean(activity.checkAllClassrooms));
    };

    const handleEditTypeChange = (newType) => {
        setEditType(newType);
        setEditMinPercent(newType === 'sub' ? 100 : 80);
    };

    const handleSaveEdit = async () => {
        if (!editingActivity || !editName.trim()) return toast.error("กรุณาระบุชื่อกิจกรรม");
        setIsSavingEdit(true);
        try {
            const numericPercent = Number(editMinPercent);
            const cleanedEmail = editResponsibleEmail.trim().toLowerCase();
            await updateDoc(doc(db, "activities", editingActivity.id), {
                activityName: editName.trim(),
                activityType: editType,
                minPercent: numericPercent,
                lateAsAbsent: editLateAsAbsent,
                responsibleEmail: cleanedEmail,
                checkAllClassrooms: Boolean(editCheckAllClassrooms)
            });

            await setDoc(doc(db, "evaluation_rules", editingActivity.id), {
                minPercent: numericPercent,
                lateAsAbsent: editLateAsAbsent,
                leaveRatio: 0.5,
                activityType: editType
            }, { merge: true });

            setEditingActivity(null);
            fetchSettingsAndActivities();
            toast.success("อัปเดตเกณฑ์การประเมินเรียบร้อย");
        } catch (error) {
            console.error(error);
            toast.error("เกิดข้อผิดพลาดในการอัปเดต");
        } finally {
            setIsSavingEdit(false);
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm("คุณต้องการลบกิจกรรมนี้ถาวรใช่หรือไม่?")) return;
        try {
            await deleteDoc(doc(db, "activities", id));
            await deleteDoc(doc(db, "evaluation_rules", id));
            fetchSettingsAndActivities();
            toast.success("ลบข้อมูลเรียบร้อย");
        } catch (error) {
            toast.error("ไม่สามารถลบได้");
        }
    };

    const currentAvailableSemesters = semestersByYear[academicYear] || [];

    return (
        <div className="p-8 bg-gray-950 min-h-screen text-white">
            <Toaster position="top-center" />
            <div className="max-w-4xl mx-auto">
                <header className="mb-8 flex justify-between items-center">
                    <h1 className="text-2xl font-bold">รายการกิจกรรมและเงื่อนไข</h1>
                    <button onClick={() => router.back()} className="flex items-center gap-2 text-gray-400 hover:text-white transition">
                        ← ย้อนกลับ
                    </button>
                </header>
                
                {/* Form Section */}
                <div className="bg-gray-900 p-6 rounded-2xl border border-gray-700 space-y-4 mb-8">
                    <input 
                        value={name} 
                        onChange={(e) => setName(e.target.value)} 
                        placeholder="ระบุชื่อกิจกรรม เช่น เข้าแถวหน้าเสาธง, ตรวจเครื่องแต่งกาย" 
                        className="w-full p-4 bg-gray-800 rounded-xl border border-gray-700 outline-none focus:border-indigo-500" 
                    />
                    
                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-2">
                            <label className="text-xs text-gray-400 font-semibold">ประเภทกิจกรรม</label>
                            <select 
                                value={activityType} 
                                onChange={(e) => handleNewTypeChange(e.target.value)} 
                                className="p-4 bg-gray-800 rounded-xl border border-gray-700"
                            >
                                <option value="main">📌 กิจกรรมหลัก (สะสมตลอดเทอม)</option>
                                <option value="sub">⚡ กิจกรรมย่อย (วันเดียวจบ/เข้าร่วม)</option>
                            </select>
                        </div>
                        <div className="flex flex-col gap-2">
                            <label className="text-xs text-gray-400 font-semibold">ปีการศึกษา</label>
                            <select value={academicYear} onChange={(e) => handleYearChange(e.target.value)} className="p-4 bg-gray-800 rounded-xl border border-gray-700">
                                {years.map(y => <option key={y} value={y}>ปีการศึกษา {y}</option>)}
                            </select>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <label className="text-xs text-gray-400 font-semibold">ภาคเรียน</label>
                        <select value={semester} onChange={(e) => setSemester(e.target.value)} className="p-4 bg-gray-800 rounded-xl border border-gray-700">
                            <option value="">-- เลือกภาคเรียน --</option>
                            {currentAvailableSemesters.map(sem => (
                                <option key={sem} value={sem}>ภาคเรียนที่ {sem}</option>
                            ))}
                        </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 p-4 bg-gray-800 rounded-xl border border-gray-700">
                        <label>เกณฑ์ขั้นต่ำ (%): 
                            <input type="number" value={minPercent} onChange={e => setMinPercent(e.target.value)} className="bg-gray-700 p-2 ml-2 rounded w-20 text-center"/>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input type="checkbox" checked={lateAsAbsent} onChange={e => setLateAsAbsent(e.target.checked)} className="w-5 h-5"/> สาย = ขาด
                        </label>
                    </div>

                    <div className="p-4 bg-gray-800/80 rounded-xl border border-gray-700 space-y-3">
                        <label className="flex items-center gap-2.5 cursor-pointer text-sm font-semibold text-amber-300">
                            <input
                                type="checkbox"
                                checked={checkAllClassrooms}
                                onChange={(e) => setCheckAllClassrooms(e.target.checked)}
                                className="w-4 h-4"
                            />
                            <span>ให้ครูผู้รับผิดชอบเช็คได้ทุกห้อง (ครูที่ปรึกษาอื่นไม่ต้องเช็คเอง)</span>
                        </label>
                        <div>
                            <label className="block text-xs text-gray-400 mb-1">เลือกครูผู้รับผิดชอบหลัก</label>
                            <select
                                value={responsibleEmail}
                                onChange={(e) => setResponsibleEmail(e.target.value)}
                                className="w-full p-3 bg-gray-900 rounded-xl border border-gray-700 outline-none focus:border-amber-500 text-sm"
                            >
                                <option value="">-- ไม่ระบุครูผู้รับผิดชอบเฉพาะ (ให้ครูที่ปรึกษาเช็คห้องตนเอง) --</option>
                                {teachers.map(t => (
                                    <option key={t.id} value={t.email}>
                                        {t.name} ({t.email})
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>
                    
                    <button onClick={handleAdd} className="w-full bg-indigo-600 hover:bg-indigo-500 py-4 rounded-xl font-bold transition">
                        บันทึกกิจกรรมและเงื่อนไข
                    </button>
                </div>

                {/* List Section */}
                <div className="bg-gray-900 rounded-2xl border border-gray-700 overflow-hidden">
                    {activities.length > 0 ? activities.map(a => (
                        <div key={a.id} className="p-4 border-b border-gray-700 flex flex-wrap justify-between items-center gap-3 hover:bg-gray-800 transition">
                            <div>
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <span className="font-bold">{a.activityName}</span>
                                    <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${a.activityType === 'sub' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'}`}>
                                        {a.activityType === 'sub' ? '⚡ กิจกรรมย่อย' : '📌 กิจกรรมหลัก'}
                                    </span>
                                    <span className="text-xs px-2.5 py-1 rounded-full font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                        เกณฑ์ผ่าน {a.minPercent}%
                                    </span>
                                    {a.checkAllClassrooms && (
                                        <span className="text-xs px-2.5 py-1 rounded-full font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                            👤 ครูผู้รับผิดชอบเช็คทุกห้อง
                                        </span>
                                    )}
                                </div>
                                <span className="text-xs text-gray-400 mt-1 block">
                                    ปี {a.academicYear} | ภาค {a.semester} {a.lateAsAbsent ? '• นับสายเป็นขาด' : ''} {a.responsibleEmail ? `• ผู้รับผิดชอบ: ${getTeacherLabel(a.responsibleEmail)}` : ''}
                                </span>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => openEditModal(a)}
                                    className="text-amber-300 hover:text-amber-200 font-bold px-4 py-2 border border-amber-700/70 bg-amber-950/30 hover:bg-amber-900/40 rounded-lg transition text-sm"
                                >
                                    ✏️ แก้ไขเกณฑ์
                                </button>
                                <button onClick={() => handleDelete(a.id)} className="text-red-400 hover:text-red-300 font-bold px-4 py-2 border border-red-900 rounded-lg text-sm">
                                    ลบ
                                </button>
                            </div>
                        </div>
                    )) : (
                        <div className="p-8 text-center text-gray-500">ยังไม่มีกิจกรรมในรายการ (หรือยังไม่ได้เลือกภาคเรียน)</div>
                    )}
                </div>
            </div>

            {/* Edit Modal */}
            {editingActivity && (
                <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50">
                    <div className="bg-gray-900 border border-gray-700 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl">
                        <div className="flex justify-between items-center border-b border-gray-800 pb-3">
                            <h2 className="text-lg font-bold text-white">แก้ไขเกณฑ์การประเมิน</h2>
                            <button onClick={() => setEditingActivity(null)} className="text-gray-400 hover:text-white text-xl leading-none">×</button>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-xs text-gray-400 font-semibold mb-1.5">ชื่อกิจกรรม</label>
                                <input
                                    value={editName}
                                    onChange={(e) => setEditName(e.target.value)}
                                    className="w-full p-3 bg-gray-800 rounded-xl border border-gray-700 outline-none focus:border-indigo-500 text-sm"
                                />
                            </div>

                            <div>
                                <label className="block text-xs text-gray-400 font-semibold mb-1.5">รูปแบบการเช็คและการประเมิน</label>
                                <select
                                    value={editType}
                                    onChange={(e) => handleEditTypeChange(e.target.value)}
                                    className="w-full p-3 bg-gray-800 rounded-xl border border-gray-700 text-sm"
                                >
                                    <option value="main">📌 หลายครั้งต่อเทอม (เกณฑ์เริ่มต้น 80%)</option>
                                    <option value="sub">⚡ ครั้งเดียวจบ / แบบกิจกรรมย่อย (เกณฑ์เริ่มต้น 100%)</option>
                                </select>
                            </div>

                            <div className="flex items-center justify-between gap-4 p-3.5 bg-gray-800 rounded-xl border border-gray-700 text-sm">
                                <label className="flex items-center gap-2">
                                    <span>เกณฑ์ผ่าน (%):</span>
                                    <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        value={editMinPercent}
                                        onChange={(e) => setEditMinPercent(e.target.value)}
                                        className="bg-gray-700 p-1.5 rounded w-20 text-center font-bold"
                                    />
                                </label>
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={editLateAsAbsent}
                                        onChange={(e) => setEditLateAsAbsent(e.target.checked)}
                                        className="w-4 h-4"
                                    />
                                    <span>สาย = ขาด</span>
                                </label>
                            </div>

                            <div className="p-3.5 bg-gray-800 rounded-xl border border-gray-700 space-y-2.5 text-sm">
                                <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-300">
                                    <input
                                        type="checkbox"
                                        checked={editCheckAllClassrooms}
                                        onChange={(e) => setEditCheckAllClassrooms(e.target.checked)}
                                        className="w-4 h-4"
                                    />
                                    <span>ให้ครูผู้รับผิดชอบเช็คได้ทุกห้อง</span>
                                </label>
                                <div>
                                    <label className="block text-xs text-gray-400 mb-1">เลือกครูผู้รับผิดชอบหลัก</label>
                                    <select
                                        value={editResponsibleEmail}
                                        onChange={(e) => setEditResponsibleEmail(e.target.value)}
                                        className="w-full p-2.5 bg-gray-900 rounded-lg border border-gray-700 outline-none focus:border-amber-500 text-xs"
                                    >
                                        <option value="">-- ไม่ระบุครูผู้รับผิดชอบเฉพาะ --</option>
                                        {teachers.map(t => (
                                            <option key={t.id} value={t.email}>
                                                {t.name} ({t.email})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        <div className="flex gap-3 pt-2">
                            <button
                                onClick={() => setEditingActivity(null)}
                                className="flex-1 py-3 rounded-xl bg-gray-800 hover:bg-gray-700 font-bold text-sm transition"
                            >
                                ยกเลิก
                            </button>
                            <button
                                onClick={handleSaveEdit}
                                disabled={isSavingEdit}
                                className="flex-1 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-bold text-sm transition disabled:opacity-50"
                            >
                                {isSavingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}