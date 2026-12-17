// Seed catalog + migrated mock bank (stable external_code = legacy mockBank id)
export const CATALOG_AREAS = [
  { slug:'lectora', name:'Comprensión lectora', kind:'transversal', isModule:false, isDiagnostic:false, questionQuota:30,
    description:'Evalúa la capacidad de comprender, analizar e interpretar textos.', subareas:[
      {slug:'ambito-estudio',name:'Ámbito de estudio',questionQuota:15},
      {slug:'ambito-participacion-social',name:'Ámbito de participación social',questionQuota:15},
    ]},
  { slug:'redaccion', name:'Redacción indirecta', kind:'transversal', isModule:false, isDiagnostic:false, questionQuota:30,
    description:'Evalúa la capacidad de identificar pasajes textuales claros, correctos y coherentes.', subareas:[
      {slug:'estudio',name:'Estudio',questionQuota:15},
      {slug:'participacion-social',name:'Participación social',questionQuota:15},
    ]},
  { slug:'matematica', name:'Pensamiento matemático', kind:'transversal', isModule:false, isDiagnostic:false, questionQuota:30,
    description:'Evalúa la comprensión y aplicación de conceptos matemáticos para resolver problemas.', subareas:[
      {slug:'comprension-matematica',name:'Comprensión de lo matemático',questionQuota:18},
      {slug:'matematizacion',name:'Matematización',questionQuota:12},
    ]},
  { slug:'ingles', name:'Inglés (diagnóstico)', kind:'diagnostico', isModule:false, isDiagnostic:true, questionQuota:30,
    description:'Diagnóstico de nivel B1 (independiente, no suma al puntaje global).', subareas:[
      {slug:'comprension-lectora',name:'Comprensión lectora',questionQuota:15},
      {slug:'redaccion-indirecta',name:'Redacción indirecta',questionQuota:15},
    ]},
  // Disciplinar modules (official catalog)
  { slug:'mod-biologia', name:'Biología', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Procesos celulares, genética, evolución y ecología.', subareas:[
    {slug:'sistemas-biologicos',name:'Sistemas biológicos',questionQuota:11},{slug:'sistemas-vivos',name:'Sistemas de los seres vivos',questionQuota:5},{slug:'sistemas-ecologicos',name:'Sistemas ecológicos',questionQuota:5},{slug:'biologia-humana',name:'Biología humana y salud',questionQuota:3}]},
  { slug:'mod-calculo', name:'Cálculo diferencial e integral', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Límites, derivadas e integrales.', subareas:[
    {slug:'limites',name:'Cálculo de límites',questionQuota:6},{slug:'derivada',name:'La derivada',questionQuota:10},{slug:'integral',name:'La integral',questionQuota:8}]},
  { slug:'mod-ciencias-salud', name:'Ciencias de la Salud', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Bases de salud, promoción y prevención.', subareas:[
    {slug:'bases-salud',name:'Bases para la salud',questionQuota:6},{slug:'ciencias-medicas',name:'Ciencias básicas médicas',questionQuota:9},{slug:'salud-publica',name:'Salud pública y sociedad',questionQuota:9}]},
  { slug:'mod-derecho', name:'Derecho', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Fundamentos jurídicos y áreas del derecho.', subareas:[
    {slug:'fundamentos-derecho',name:'Fundamentos de derecho',questionQuota:10},{slug:'derecho-publico',name:'Derecho público',questionQuota:8},{slug:'derecho-privado-social',name:'Derecho privado y social',questionQuota:6}]},
  { slug:'mod-economia', name:'Economía', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Microeconomía, macroeconomía y finanzas.', subareas:[
    {slug:'microeconomia',name:'Microeconomía',questionQuota:7},{slug:'macroeconomia',name:'Macroeconomía',questionQuota:12},{slug:'finanzas-economia',name:'Finanzas y economía financiera',questionQuota:5}]},
  { slug:'mod-fisica', name:'Física', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Mecánica, ondas, termodinámica y electromagnetismo.', subareas:[
    {slug:'mecanica',name:'Mecánica y momento angular',questionQuota:6},{slug:'ondas-optica',name:'Ondas, luz y sonido (óptica)',questionQuota:5},{slug:'electricidad-magnetismo',name:'Electricidad y magnetismo',questionQuota:6},{slug:'termodinamica-fluidos',name:'Termodinámica y fluidos',questionQuota:7}]},
  { slug:'mod-historia', name:'Historia', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Historia de México y universal.', subareas:[
    {slug:'mexico-siglo-xix',name:'México: siglo XIX',questionQuota:10},{slug:'mexico-siglo-xx-xxi',name:'México: siglos XX y XXI',questionQuota:9},{slug:'universal-siglo-xx',name:'Historia universal siglo XX',questionQuota:5}]},
  { slug:'mod-literatura', name:'Literatura', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Comprensión y análisis de textos literarios.', subareas:[
    {slug:'comprension-literaria',name:'Comprensión de textos literarios',questionQuota:16},{slug:'analisis-literario',name:'Análisis de textos literarios',questionQuota:8}]},
  { slug:'mod-matematicas-financieras', name:'Matemáticas financieras', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Interés, anualidades y evaluación financiera.', subareas:[
    {slug:'interes',name:'Interés',questionQuota:7},{slug:'anualidades-amortizacion',name:'Anualidades y amortización',questionQuota:12},{slug:'evaluacion-financiera',name:'Evaluación financiera',questionQuota:5}]},
  { slug:'mod-quimica', name:'Química', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Estructura de la materia, reacciones y estequiometría.', subareas:[
    {slug:'estructura-materia',name:'Estructura de la materia',questionQuota:7},{slug:'reacciones-quimicas',name:'Reacciones químicas',questionQuota:9},{slug:'sistemas-quimicos',name:'Sistemas químicos',questionQuota:8}]},
  { slug:'mod-admin', name:'Administración', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Fundamentos de administración y gestión.', subareas:[
    {slug:'fundamentos-admin',name:'Fundamentos de administración',questionQuota:6},{slug:'desarrollo-empresarial',name:'Desarrollo empresarial',questionQuota:9},{slug:'gestion-areas-funcionales',name:'Gestión de áreas funcionales',questionQuota:9}]},
  { slug:'mod-aritmetica', name:'Aritmética', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Operaciones, proporciones y fundamentos aritméticos.', subareas:[
    {slug:'problemas-aritmeticos',name:'Resolución de problemas aritméticos',questionQuota:12},{slug:'teoria-aritmetica',name:'Problemas de teoría aritmética',questionQuota:12}]},
  { slug:'mod-ciencias-exp', name:'Ciencias Experimentales', kind:'modulo', isModule:true, isGeneral:true, isDiagnostic:false, questionQuota:24, description:'Módulo general (se elige junto con Ciencias Sociales).', subareas:[
    {slug:'biologia',name:'Biología',questionQuota:8},{slug:'quimica',name:'Química',questionQuota:8},{slug:'fisica',name:'Física',questionQuota:8}]},
  { slug:'mod-ciencias-sociales', name:'Ciencias Sociales', kind:'modulo', isModule:true, isGeneral:true, isDiagnostic:false, questionQuota:24, description:'Módulo general (se elige junto con Ciencias Experimentales).', subareas:[
    {slug:'derecho',name:'Derecho',questionQuota:8},{slug:'economia',name:'Economía',questionQuota:8},{slug:'sociologia',name:'Sociología y antropología',questionQuota:8}]},
  { slug:'mod-filosofia', name:'Filosofía', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Ética, pensamiento filosófico y lógica.', subareas:[
    {slug:'etica-sociedad',name:'Ética y sociedad',questionQuota:6},{slug:'pensamiento-filosofico',name:'Pensamiento filosófico',questionQuota:9},{slug:'habilidades-argumentativas',name:'Habilidades argumentativas',questionQuota:9}]},
  { slug:'mod-ingles-mod', name:'Inglés (módulo disciplinar)', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Producción escrita y oral en inglés.', subareas:[
    {slug:'produccion-escrita',name:'Producción escrita',questionQuota:14},{slug:'produccion-oral',name:'Producción oral',questionQuota:10}]},
  { slug:'mod-premedicina', name:'Premedicina', kind:'modulo', isModule:true, isStandalone:true, isDiagnostic:false, questionQuota:48, description:'Módulo único de 48 reactivos (no se combina).', subareas:[
    {slug:'biologia-premed',name:'Biología',questionQuota:12},{slug:'quimica-premed',name:'Química',questionQuota:12},{slug:'psicologia',name:'Psicología',questionQuota:12},{slug:'lenguaje-escrito',name:'Lenguaje escrito',questionQuota:6},{slug:'estadistica',name:'Estadística',questionQuota:6}]},
  { slug:'mod-prob-estadistica', name:'Probabilidad y estadística', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Medidas, probabilidad e inferencia.', subareas:[
    {slug:'medidas-estadisticas',name:'Medidas para el análisis de datos',questionQuota:6},{slug:'probabilidad',name:'Probabilidad',questionQuota:9},{slug:'inferencia',name:'Inferencia',questionQuota:9}]},
  { slug:'mod-psicologia', name:'Psicología', kind:'modulo', isModule:true, isDiagnostic:false, questionQuota:24, description:'Fundamentos, desarrollo y procesos psicológicos.', subareas:[
    {slug:'fundamentos-psicologia',name:'Fundamentos de psicología',questionQuota:6},{slug:'desarrollo-humano',name:'Desarrollo humano',questionQuota:9},{slug:'procesos-psicologicos',name:'Procesos y aplicaciones psicológicas',questionQuota:9}]},
];
