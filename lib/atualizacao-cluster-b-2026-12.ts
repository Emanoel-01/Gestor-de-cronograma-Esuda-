// Atualização pontual do Cluster B conforme o Word de 14/12/2026
// Uso único na coleção classes do schedule SCHEDULE_B.
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  DocumentData,
  DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase';

const SCHEDULE_B = 'kzQVwaCakQXzQIu30kMc';
const CURSO_ACU = { courseId: 'BE9gp5nApC8qIPxwclvQ', courseName: 'Acústica Arquitetônica e Iluminação' };
const CURSO_NEU = { courseId: '4gob69LY2vjNZQ3ymTM0', courseName: 'Neuroarquitetura' };
const INCLUIR_REBEKA = false;
const IMERSAO_NOME = 'Aula Extra – Trilha de Imersões – Design de Superfícies (Opcional)';
const IMERSAO_OBS = 'Opcional. Os alunos assistem à aula na sala de Design de Interiores.';

const PROFESSORES_NOMES = {
  BUARQUE: 'Francisco Buarque',
  RAMON: 'Ramon Araújo',
  ELLIHIMAS: 'Francisco Ellihimas',
  HILMA: 'Hilma de Oliveira Santos Ferreira',
  FABIO: 'Fabio Torres Cunha',
  REBEKA: 'Rebeka Zambon',
} as const;

type ProfessorKey = keyof typeof PROFESSORES_NOMES;
type CursoTag = 'ACU' | 'NEU' | 'INT';

export interface AlteracaoAula {
  id: string;
  ref: DocumentReference<DocumentData>;
  cursoTag: CursoTag;
  dadosAtuais: Record<string, any>;
  novosDados: Record<string, any>;
  linhaResumo: string;
}

export interface CriacaoAula {
  cursoTag: 'ACU' | 'NEU';
  dados: Record<string, any>;
  linhaResumo: string;
}

export interface PlanoClusterB {
  scheduleId: string;
  alteracoes: AlteracaoAula[];
  criacoes: CriacaoAula[];
}

const norm = (s: string) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

function formatBr(d: string): string {
  if (!d) return '';
  const [ano, mes, dia] = d.split('-');
  if (!ano || !mes || !dia) return d;
  return `${dia}/${mes}/${ano}`;
}

function baixarBackup(conteudo: unknown) {
  const blob = new Blob([JSON.stringify(conteudo, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'backup-cluster-b-antes-2026-12.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface AulaValidada {
  id: string;
  ref: DocumentReference<DocumentData>;
  data: Record<string, any>;
}

async function lerEValidarAula(
  id: string,
  dataEsperada: string,
  inicioDisciplinaEsperado: string
): Promise<{ ok: true; aula: AulaValidada } | { ok: false; message: string }> {
  const ref = doc(db, 'classes', id);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    return { ok: false, message: `Aula ${id} não encontrada na coleção classes.` };
  }

  const data = snap.data() as Record<string, any>;

  if (data.scheduleId !== SCHEDULE_B) {
    return {
      ok: false,
      message: `Aula ${id}: scheduleId encontrado "${data.scheduleId ?? '(vazio)'}", esperado "${SCHEDULE_B}".`,
    };
  }

  if (data.date !== dataEsperada) {
    return {
      ok: false,
      message: `Aula ${id}: date encontrada "${data.date ?? '(vazio)'}", esperada "${dataEsperada}".`,
    };
  }

  const discAtual = String(data.disciplineName ?? '');
  if (!norm(discAtual).startsWith(norm(inicioDisciplinaEsperado))) {
    return {
      ok: false,
      message: `Aula ${id}: disciplineName encontrado "${discAtual || '(vazio)'}", esperado começar com "${inicioDisciplinaEsperado}".`,
    };
  }

  return { ok: true, aula: { id, ref, data } };
}

export async function prepararAtualizacaoClusterB(): Promise<
  { ok: true; resumo: string; plano: PlanoClusterB } | { ok: false; message: string }
> {
  try {
    const incluirRebeka: boolean = INCLUIR_REBEKA;

    // Confirmar existência do schedule do Cluster B
    const schedSnap = await getDoc(doc(db, 'schedules', SCHEDULE_B));
    if (!schedSnap.exists()) {
      return { ok: false, message: `Cronograma Cluster B (${SCHEDULE_B}) não encontrado.` };
    }

    // Buscar e validar professores
    const teachersSnap = await getDocs(collection(db, 'teachers'));
    const teacherNameById = new Map<string, string>();
    const teacherIdByNormName = new Map<string, string>();

    for (const d of teachersSnap.docs) {
      const name = String(d.data().name ?? '');
      teacherNameById.set(d.id, name);
      if (name) {
        teacherIdByNormName.set(norm(name), d.id);
      }
    }

    const chavesNecessarias: ProfessorKey[] = ['BUARQUE', 'RAMON', 'ELLIHIMAS', 'HILMA', 'FABIO'];
    if (incluirRebeka) {
      chavesNecessarias.push('REBEKA');
    }

    const profIds: Partial<Record<ProfessorKey, string>> = {};
    const faltando: string[] = [];

    for (const chave of chavesNecessarias) {
      const nome = PROFESSORES_NOMES[chave];
      const id = teacherIdByNormName.get(norm(nome));
      if (!id) {
        faltando.push(nome);
      } else {
        profIds[chave] = id;
      }
    }

    if (faltando.length > 0) {
      return {
        ok: false,
        message: `Professores não encontrados na coleção teachers: ${faltando.join(', ')}. Nada foi gravado.`,
      };
    }

    const BUARQUE = profIds.BUARQUE!;
    const RAMON = profIds.RAMON!;
    const ELLIHIMAS = profIds.ELLIHIMAS!;
    const HILMA = profIds.HILMA!;
    const FABIO = profIds.FABIO!;
    const REBEKA = profIds.REBEKA;

    // Ler e validar TODAS as aulas existentes ANTES de qualquer alteração
    const validacoes: Array<{ id: string; date: string; prefix: string }> = [
      // A1
      { id: 'X0SUXXzHYvcafIjwUuaT', date: '2026-11-14', prefix: 'Acústica Arquitetônica para Ambientes de Convivência' },
      { id: 'SNCtmh9kohK1zMmSAyrW', date: '2026-11-28', prefix: 'Acústica Arquitetônica para Ambientes de Convivência' },
      // A2
      { id: '3Drundz2QDJRWsSSP8A3', date: '2027-01-16', prefix: 'Luminotécnica para Ambientes de Performance' },
      { id: 'iUAbc9j2EQ2qQwxq4ny5', date: '2027-01-23', prefix: 'Luminotécnica para Ambientes de Performance' },
      // A3
      { id: 'g7jvDrhOkrOH2hraRlAr', date: '2027-01-30', prefix: 'Engenharia Acústica para Grandes Ambientes' },
      { id: 'RiupsWKZ1RxxKpXvembq', date: '2027-02-13', prefix: 'Engenharia Acústica para Grandes Ambientes' },
      // A4
      { id: 'uoNriD6V8h5ymXE09NgA', date: '2027-03-13', prefix: 'Acústica e Iluminação na Escala da Cidade' },
      // A5
      { id: 'Q6BSg9HORFE3K5kDsmbH', date: '2027-03-20', prefix: 'Acústica e Iluminação na Escala da Cidade' },
      // N1
      { id: 'LcEeBSKtMILWz8DiUkzk', date: '2026-11-14', prefix: 'Neuroiluminação e Ritmos Biológicos' },
      { id: 'iEhzdxZOLPvJXRKLmBA1', date: '2026-11-28', prefix: 'Neuroiluminação e Ritmos Biológicos' },
    ];

    if (incluirRebeka) {
      // I1
      validacoes.push(
        { id: 'QYPRyslyxkOy6Qs4if1e', date: '2027-01-16', prefix: 'Design do Mobiliário' },
        { id: 'QMNdSitMJDRNVEpJFRVI', date: '2027-01-23', prefix: 'Design do Mobiliário' }
      );
    }

    const resultados = await Promise.all(
      validacoes.map(v => lerEValidarAula(v.id, v.date, v.prefix))
    );

    const aulasMap = new Map<string, AulaValidada>();
    for (const res of resultados) {
      if (!res.ok) {
        return { ok: false, message: `${res.message} Nada foi gravado.` };
      }
      aulasMap.set(res.aula.id, res.aula);
    }

    const getAula = (id: string): AulaValidada => aulasMap.get(id)!;

    // Guardar nomes originais das disciplinas antes de qualquer alteração
    const NOME_CONVIVENCIA = String(getAula('X0SUXXzHYvcafIjwUuaT').data.disciplineName);
    const NOME_LUMI_PERF = String(getAula('3Drundz2QDJRWsSSP8A3').data.disciplineName);
    const NOME_ENG_ACU = String(getAula('g7jvDrhOkrOH2hraRlAr').data.disciplineName);
    const NOME_NEUROILUM = String(getAula('LcEeBSKtMILWz8DiUkzk').data.disciplineName);

    const formatProfs = (teacherIds?: unknown, teacherId?: unknown): string => {
      if (Array.isArray(teacherIds) && teacherIds.length > 0) {
        return teacherIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map(id => teacherNameById.get(id) || id)
          .join(', ') || 'Sem professor';
      }
      if (typeof teacherId === 'string' && teacherId.trim().length > 0) {
        return teacherNameById.get(teacherId) || teacherId;
      }
      return 'Sem professor';
    };

    const alteracoes: AlteracaoAula[] = [];
    const criacoes: CriacaoAula[] = [];

    const registrarAlteracao = (
      id: string,
      cursoTag: CursoTag,
      novosDados: Record<string, any>
    ) => {
      const aula = getAula(id);
      const dataAtual = String(aula.data.date || '');
      const discAtual = String(aula.data.disciplineName || '');
      const profAtual = formatProfs(aula.data.teacherIds, aula.data.teacherId);

      const novaData = novosDados.date !== undefined ? String(novosDados.date) : dataAtual;
      const novaDisc = novosDados.disciplineName !== undefined ? String(novosDados.disciplineName) : discAtual;
      const novoProf =
        novosDados.teacherIds !== undefined || novosDados.teacherId !== undefined
          ? formatProfs(novosDados.teacherIds, novosDados.teacherId)
          : profAtual;

      const prefixoNovaData = novaData !== dataAtual ? `${formatBr(novaData)} ` : '';
      const linhaResumo = `ALTERAR [${cursoTag}] ${formatBr(dataAtual)}: ${discAtual} / ${profAtual} -> ${prefixoNovaData}${novaDisc} / ${novoProf}`;

      alteracoes.push({
        id: aula.id,
        ref: aula.ref,
        cursoTag,
        dadosAtuais: aula.data,
        novosDados,
        linhaResumo,
      });
    };

    const registrarCriacao = (cursoTag: 'ACU' | 'NEU', dados: Record<string, any>) => {
      const prof = formatProfs(dados.teacherIds, dados.teacherId);
      const linhaResumo = `CRIAR [${cursoTag}] ${formatBr(String(dados.date))}: ${dados.disciplineName} / ${prof}`;
      criacoes.push({
        cursoTag,
        dados,
        linhaResumo,
      });
    };

    // =========================================================================
    // ACÚSTICA
    // =========================================================================
    // A1
    const dadosImersao = {
      disciplineName: IMERSAO_NOME,
      teacherIds: [] as string[],
      teacherId: '',
      observation: IMERSAO_OBS,
      modalidade: 'Presencial',
    };
    registrarAlteracao('X0SUXXzHYvcafIjwUuaT', 'ACU', { ...dadosImersao });
    registrarAlteracao('SNCtmh9kohK1zMmSAyrW', 'ACU', { ...dadosImersao });

    // A2
    const dadosA2 = {
      disciplineName: NOME_CONVIVENCIA,
      teacherIds: [BUARQUE],
      teacherId: BUARQUE,
    };
    registrarAlteracao('3Drundz2QDJRWsSSP8A3', 'ACU', { ...dadosA2 });
    registrarAlteracao('iUAbc9j2EQ2qQwxq4ny5', 'ACU', { ...dadosA2 });

    // A3
    const dadosA3 = {
      disciplineName: NOME_LUMI_PERF,
      teacherIds: [RAMON],
      teacherId: RAMON,
    };
    registrarAlteracao('g7jvDrhOkrOH2hraRlAr', 'ACU', { ...dadosA3 });
    registrarAlteracao('RiupsWKZ1RxxKpXvembq', 'ACU', { ...dadosA3 });

    // A4
    registrarAlteracao('uoNriD6V8h5ymXE09NgA', 'ACU', {
      disciplineName: 'Acústica na Escala da Cidade',
      teacherIds: [ELLIHIMAS],
      teacherId: ELLIHIMAS,
      sessionCount: 1,
      sessionGapWeeks: null,
    });

    // A5
    registrarAlteracao('Q6BSg9HORFE3K5kDsmbH', 'ACU', {
      date: '2027-04-03',
      disciplineName: 'Iluminação na Escala da Cidade',
      teacherIds: [],
      teacherId: '',
      order: 21,
      classNumber: 1,
      sessionCount: 1,
      sessionGapWeeks: null,
    });

    // A6 — CRIAR 2 aulas de Acústica
    registrarCriacao('ACU', {
      scheduleId: SCHEDULE_B,
      ...CURSO_ACU,
      isCommon: false,
      disciplineName: NOME_ENG_ACU,
      teacherIds: [ELLIHIMAS],
      teacherId: ELLIHIMAS,
      date: '2027-03-20',
      order: 20,
      classNumber: 1,
      sessionCount: 2,
      sessionGapWeeks: 1,
      observation: '',
      modalidade: 'Presencial',
    });

    registrarCriacao('ACU', {
      scheduleId: SCHEDULE_B,
      ...CURSO_ACU,
      isCommon: false,
      disciplineName: NOME_ENG_ACU,
      teacherIds: [ELLIHIMAS],
      teacherId: ELLIHIMAS,
      date: '2027-03-27',
      order: 20,
      classNumber: 2,
      sessionCount: 2,
      sessionGapWeeks: 1,
      observation: '',
      modalidade: 'Presencial',
    });

    // =========================================================================
    // NEUROARQUITETURA
    // =========================================================================
    // N1
    registrarAlteracao('LcEeBSKtMILWz8DiUkzk', 'NEU', { ...dadosImersao });
    registrarAlteracao('iEhzdxZOLPvJXRKLmBA1', 'NEU', { ...dadosImersao });

    // N2 — CRIAR 2 aulas de Neuroarquitetura
    registrarCriacao('NEU', {
      scheduleId: SCHEDULE_B,
      ...CURSO_NEU,
      isCommon: false,
      disciplineName: NOME_NEUROILUM,
      teacherIds: [HILMA],
      teacherId: HILMA,
      date: '2027-03-27',
      order: 20,
      classNumber: 1,
      sessionCount: 2,
      sessionGapWeeks: 1,
      observation: '',
      modalidade: 'Presencial',
    });

    registrarCriacao('NEU', {
      scheduleId: SCHEDULE_B,
      ...CURSO_NEU,
      isCommon: false,
      disciplineName: NOME_NEUROILUM,
      teacherIds: [FABIO],
      teacherId: FABIO,
      date: '2027-04-03',
      order: 20,
      classNumber: 2,
      sessionCount: 2,
      sessionGapWeeks: 1,
      observation: '',
      modalidade: 'Presencial',
    });

    // =========================================================================
    // INTERIORES (só se INCLUIR_REBEKA === true)
    // =========================================================================
    if (incluirRebeka && REBEKA) {
      const dadosI1 = {
        teacherIds: [REBEKA],
        teacherId: REBEKA,
      };
      registrarAlteracao('QYPRyslyxkOy6Qs4if1e', 'INT', { ...dadosI1 });
      registrarAlteracao('QMNdSitMJDRNVEpJFRVI', 'INT', { ...dadosI1 });
    }

    // Validação dos totais esperados:
    // A1(2) + A2(2) + A3(2) + A4(1) + A5(1) + N1(2) = 10 (+ I1(2) = 12 se INCLUIR_REBEKA)
    // A6(2) + N2(2) = 4 criadas
    const totalAlteradasEsperado = incluirRebeka ? 12 : 10;
    const totalCriadasEsperado = 4;

    if (alteracoes.length !== totalAlteradasEsperado || criacoes.length !== totalCriadasEsperado) {
      return {
        ok: false,
        message: `Totais divergentes: gerado ${alteracoes.length} alteradas e ${criacoes.length} criadas (esperado ${totalAlteradasEsperado} alteradas e ${totalCriadasEsperado} criadas). Nada foi gravado.`,
      };
    }

    const resumoLinhas = [
      ...alteracoes.map(a => a.linhaResumo),
      ...criacoes.map(c => c.linhaResumo),
      '',
      `Total: ${alteracoes.length} aulas alteradas e ${criacoes.length} criadas.`,
    ];

    return {
      ok: true,
      resumo: resumoLinhas.join('\n'),
      plano: {
        scheduleId: SCHEDULE_B,
        alteracoes,
        criacoes,
      },
    };
  } catch (e: any) {
    console.error('Erro ao preparar atualização do Cluster B:', e);
    return {
      ok: false,
      message: `Erro ao preparar atualização: ${e?.message || String(e)}`,
    };
  }
}

export async function aplicarAtualizacaoClusterB(
  plano: PlanoClusterB
): Promise<{ ok: boolean; message: string }> {
  try {
    // 1. Baixar backup JSON com o estado atual de todas as aulas do SCHEDULE_B
    const aulasSnap = await getDocs(
      query(collection(db, 'classes'), where('scheduleId', '==', SCHEDULE_B))
    );
    const todasAulas = aulasSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    baixarBackup({
      geradoEm: new Date().toISOString(),
      scheduleId: SCHEDULE_B,
      totalAulas: todasAulas.length,
      aulas: todasAulas,
    });

    // 2. Gravar tudo num único writeBatch + atualizar lastUpdated do schedule
    const batch = writeBatch(db);

    for (const alt of plano.alteracoes) {
      batch.update(alt.ref, alt.novosDados);
    }

    for (const cri of plano.criacoes) {
      const novaRef = doc(collection(db, 'classes'));
      batch.set(novaRef, cri.dados);
    }

    batch.update(doc(db, 'schedules', SCHEDULE_B), {
      lastUpdated: serverTimestamp(),
    });

    await batch.commit();

    return {
      ok: true,
      message: `Cluster B atualizado com sucesso! (${plano.alteracoes.length} aulas alteradas e ${plano.criacoes.length} criadas). Backup baixado.`,
    };
  } catch (e: any) {
    console.error('Erro ao aplicar atualização do Cluster B:', e);
    return {
      ok: false,
      message: `Erro ao gravar atualização do Cluster B: ${e?.message || String(e)}`,
    };
  }
}
