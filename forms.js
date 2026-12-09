/* FALCON Team — الوظائف ونماذج التقارير اليومية
   عشان تعدّل نموذج أو تضيف بند: عدّل المصفوفة الخاصة بالوظيفة هنا بس.
   أنواع الحقول: number | text | textarea | select | repeater */
(function () {
  const ROLES = {
    bd: 'تطوير الأعمال',
    telesales: 'تلي سيلز وخدمة العملاء',
    social: 'سوشيال ميديا وميديا باير',
    design: 'المحتوى والتصميم',
    admin: 'مدير',
    pending: 'في انتظار التفعيل'
  };

  const TOMORROW = { key: 'tomorrow', label: 'خطة بكرة', type: 'textarea' };

  const ENTITY_TYPES = [
    'شركة أدوية', 'شركة أعلاف', 'شركة كتاكيت', 'شركة معدات/سونار',
    'موزع مستلزمات', 'موزع أدوية', 'موزع أعلاف', 'موزع كتاكيت', 'أخرى'
  ];

  const FORMS = {
    bd: [
      {
        key: 'visits', label: 'الزيارات والمقابلات النهارده', type: 'repeater', addLabel: 'زيارة/مقابلة',
        fields: [
          { key: 'name', label: 'اسم الشركة / الموزع', type: 'text' },
          { key: 'type', label: 'النوع', type: 'select', options: ENTITY_TYPES },
          { key: 'channel', label: 'طريقة التواصل', type: 'select', options: ['زيارة', 'مكالمة', 'واتساب', 'اجتماع أونلاين'] },
          { key: 'result', label: 'النتيجة', type: 'select', options: ['مهتم', 'طلب عرض سعر', 'تفاوض', 'تم التعاقد', 'غير مهتم', 'متابعة لاحقاً'] },
          { key: 'next', label: 'الخطوة الجاية وميعادها', type: 'text' }
        ]
      },
      { key: 'offers_sent', label: 'عروض أسعار اتبعتت', type: 'number' },
      { key: 'contracts', label: 'تعاقدات اتقفلت', type: 'number' },
      { key: 'contracts_value', label: 'قيمة التعاقدات (ج.م)', type: 'number' },
      { key: 'obstacles', label: 'معوقات أو اعتراضات من العملاء', type: 'textarea' },
      TOMORROW
    ],
    telesales: [
      { key: 'calls_out', label: 'مكالمات صادرة', type: 'number' },
      { key: 'calls_in', label: 'مكالمات ورسائل واردة', type: 'number' },
      { key: 'interested', label: 'عملاء مهتمين', type: 'number' },
      { key: 'course_sales', label: 'كورسات اتباعت', type: 'number' },
      { key: 'book_sales', label: 'كتب اتباعت', type: 'number' },
      { key: 'sales_value', label: 'قيمة المبيعات (ج.م)', type: 'number' },
      { key: 'followups', label: 'متابعات متسجلة لبكرة', type: 'number' },
      { key: 'feedback', label: 'شكاوى أو ملاحظات العملاء', type: 'textarea' },
      TOMORROW
    ],
    social: [
      { key: 'posts', label: 'بوستات اتنشرت', type: 'number' },
      { key: 'reels', label: 'ريلز / فيديوهات اتنشرت', type: 'number' },
      { key: 'ad_spend', label: 'صرف الإعلانات النهارده (ج.م)', type: 'number' },
      { key: 'messages', label: 'رسائل واردة على الصفحة', type: 'number' },
      { key: 'leads', label: 'Leads اتسلمت للمبيعات', type: 'number' },
      { key: 'best_post', label: 'أحسن بوست النهارده وليه', type: 'textarea' },
      TOMORROW
    ],
    design: [
      { key: 'designs', label: 'تصميمات اتسلمت', type: 'number' },
      { key: 'videos', label: 'فيديوهات اتسلمت', type: 'number' },
      {
        key: 'tasks', label: 'المهام', type: 'repeater', addLabel: 'مهمة',
        fields: [
          { key: 'title', label: 'المهمة', type: 'text' },
          { key: 'status', label: 'الحالة', type: 'select', options: ['اتسلمت', 'شغالة', 'مستنية مراجعة', 'متأخرة'] }
        ]
      },
      { key: 'delays', label: 'مهام متأخرة وسبب التأخير', type: 'textarea' },
      TOMORROW
    ]
  };

  window.FALCON_FORMS = { ROLES, FORMS, EMPLOYEE_ROLES: ['bd', 'telesales', 'social', 'design'] };
})();
