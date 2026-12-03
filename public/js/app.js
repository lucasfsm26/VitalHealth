(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let token = localStorage.getItem('vs:token'), E = null, tA;
let alunoAtual = null, alunoDetalhe = null;
let chatRoteiro = [], chatRespostas = {}, chatPasso = 0;

/* ===== Comunicação com a API ===== */
async function api(m, url, body) {
  const r = await fetch(url, {
    method: m,
    body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && token) sair();
  if (!r.ok) throw new Error(j.erro || 'Falha na comunicação com o servidor.');
  return j;
}
async function carregar() {
  E = await api('GET', '/api/estado');
  render();
  await rota();
}
async function acao(m, u, b, msg) {
  try {
    E = await api(m, u, b);
    render();
    if (msg) aviso(msg);
  } catch (e) {
    aviso(e.message);
  }
}

/* ===== Utilitários ===== */
const fmtMl = n => n.toLocaleString('pt-BR') + ' ml';
const fmtH = m => Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0');
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function aviso(t) {
  const el = $('#aviso');
  el.textContent = t;
  el.classList.add('on');
  clearTimeout(tA);
  tA = setTimeout(() => el.classList.remove('on'), 2800);
}
function anel(id, pct, alerta) {
  const el = $('#' + id);
  if (!el) return;
  $('.prog', el).style.strokeDasharray = Math.min(100, Math.max(0, pct || 0)) + ' 100';
  el.classList.toggle('alerta', !!alerta);
}
const video = v => {
  if (!v) return '<div class="video vazio">Vídeo em breve</div>';
  const m = v.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return `<iframe class="video" src="https://www.youtube.com/embed/${m[1]}" allowfullscreen loading="lazy"></iframe>`;
  if (/vimeo/.test(v)) return `<iframe class="video" src="${esc(v)}" allowfullscreen loading="lazy"></iframe>`;
  return `<video class="video" controls preload="none" src="${esc(v)}"></video>`;
};

/* ===== Renderização (Usuário Comum) ===== */
function render() {
  if (!E || !E.usuario) return;
  const u = E.usuario;
  $('#seloTipo').hidden = false;
  $('#seloTipo').textContent = u.tipo === 'treinador' ? 'Treinador' : (u.treinador ? 'Aluno · Plano Ativo' : 'Aluno');

  if (u.tipo === 'treinador') return;

  const d = E.dia, pa = d.aguaMl / d.metaAgua * 100, s = d.sono;
  $('#saudacao').textContent = 'Olá, ' + u.nome;
  $('#aguaPct').textContent = Math.round(pa) + '%';
  $('#aguaTxt').textContent = fmtMl(d.aguaMl) + ' de ' + fmtMl(d.metaAgua);
  anel('anelAgua', pa);

  $('#kcalNum').textContent = Math.abs(d.saldo).toLocaleString('pt-BR');
  $('#kcalRot').textContent = d.saldo >= 0 ? 'kcal restantes' : 'kcal acima da meta';
  $('#kcalDet').textContent = `Meta ${d.metaKcal} + treinos ${d.gasto} − refeições ${d.consumo} (kcal)`;
  anel('anelKcal', d.consumo / (d.metaKcal + d.gasto) * 100, d.saldo < 0);

  $('#treinoNum').textContent = d.exFeitos + '/' + d.exTotal;
  $('#treinoDet').textContent = d.gasto + ' kcal gastas hoje';
  anel('anelTreino', d.exTotal ? (d.exFeitos / d.exTotal * 100) : 0);

  $('#sDeitar').value = s.deitar;
  $('#sLevantar').value = s.levantar;
  $('#sonoScore').textContent = s.score;
  $('#sonoMsg').textContent = `Descanso de ${fmtH(s.dur)}. ` + (s.score >= 85 ? 'Janela ideal atingida.' : s.score >= 60 ? 'Bom, dá para melhorar.' : 'Abaixo da meta de 23h00 às 07h30.');
  anel('anelSono', s.score, s.score < 60);

  const mapa = Object.fromEntries(E.historico.map(h => [h.data, h.pct]));
  let barras = '';
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(d.data + 'T12:00:00Z');
    dt.setUTCDate(dt.getUTCDate() - i);
    const v = mapa[dt.toISOString().slice(0, 10)], tem = v !== undefined, p = Math.min(100, v || 0);
    barras += `<div class="dia"><span>${tem ? p + '%' : ''}</span><i class="${tem ? '' : 'vazio'}" style="height:${tem ? Math.max(p, 3) : 3}%"></i><span>${dt.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')}</span></div>`;
  }
  $('#barras').innerHTML = barras;

  $('#saldoNutri').textContent = $('#saldoTreino').textContent = d.saldo >= 0
    ? `Meta diária: ${d.metaKcal} kcal · saldo de ${d.saldo} kcal restantes`
    : `Meta ultrapassada em ${Math.abs(d.saldo)} kcal`;

  const f = E.ficha;
  if ($('#fichaInfo')) {
    $('#fichaInfo').textContent = f
      ? `${f.titulo}${f.foco ? ' · Foco: ' + f.foco : ''} · ${f.frequencia}x/semana` + (f.observacoes ? ' — ' + f.observacoes : '')
      : '';
  }

  const extras = d.refeicoesExtras || [];
  $('#listaRefeicoesExtras').innerHTML = extras.length
    ? `<div class="extras-cab"><strong>Refeições registradas hoje (${extras.length})</strong></div>` +
      extras.map(ex => `<div class="extra-item">
        <div>
          <strong>${esc(ex.bloco)}</strong> · <span>${esc(ex.descricao)}</span>
          <small>${ex.kcal} kcal</small>
        </div>
        <button type="button" class="btn fantasma btn-sm" data-del-ref="${ex.id}">Remover</button>
      </div>`).join('')
    : '<p class="suave pequeno">Nenhuma refeição livre registrada hoje.</p>';

  $('#listaNutri').innerHTML = d.refeicoes.map(r => `<div class="bloco"><h2>${esc(r.bloco)} · alvo ${r.alvo} kcal</h2>
    <button class="item ${r.feito ? 'feito' : ''}" data-ref="${esc(r.id)}" data-bloco="${esc(r.bloco)}" data-feito="${r.feito ? 1 : 0}"><span class="check">${r.feito ? '✓' : ''}</span>
    <span>${r.itens.map(i => `${esc(i.nome)} — ${i.g} g`).join('<br>')}<small>${r.kcal} kcal nesta refeição</small></span></button></div>`).join('');

  const abertos = $$('details.treino[open]').map(x => x.dataset.id);
  $('#listaTreino').innerHTML = d.treinos.map(t => {
    const feitos = t.exercicios.filter(e => e.feito).length;
    return `<details class="treino ${feitos === t.exercicios.length && t.exercicios.length > 0 ? 'feito' : ''}" data-id="${esc(t.id)}" ${abertos.includes(t.id) ? 'open' : ''}>
      <summary><span>${esc(t.nome)}</span><span class="suave">${feitos}/${t.exercicios.length} exercícios</span></summary>` +
      t.exercicios.map(e => `<div class="ex ${e.feito ? 'feito' : ''}"><h3>${esc(e.nome)}</h3><span class="suave">${esc(e.info)} · ${e.kcal} kcal</span>${video(e.video)}
        <button class="btn" data-ex="${esc(e.id)}" data-nome="${esc(e.nome)}" data-feito="${e.feito ? 1 : 0}">${e.feito ? 'Concluído ✓ (desfazer)' : 'Exercício concluído'}</button></div>`).join('') + '</details>';
  }).join('');
}

/* ===== Hidratação e Nutrição Dinâmicas ===== */
$('#formAguaLivre').addEventListener('submit', async e => {
  e.preventDefault();
  const ml = Math.round(+$('#aguaMlLivre').value);
  if (!(ml >= 1 && ml <= 5000)) {
    aviso('Informe uma quantidade entre 1 e 5.000 ml.');
    return;
  }
  await acao('POST', '/api/agua', { ml }, `+${ml} ml registrados`);
  $('#aguaMlLivre').value = '';
});

$('#formRefeicaoLivre').addEventListener('submit', async e => {
  e.preventDefault();
  const bloco = $('#refBloco').value;
  const kcal = Math.round(+$('#refKcal').value);
  const descricao = $('#refDesc').value.trim();
  if (!descricao || !(kcal >= 1 && kcal <= 10000)) {
    aviso('Preencha a descrição e as calorias (1 a 10.000 kcal).');
    return;
  }
  await acao('POST', '/api/nutricao/refeicoes', { bloco, descricao, kcal }, `Refeição "${descricao}" concluída e adicionada (${kcal} kcal)`);
  $('#refKcal').value = '';
  $('#refDesc').value = '';
});

/* ===== Plano e Pagamento Figurativo (Perfil) ===== */
async function carregarPlano() {
  if (!E || !E.usuario || E.usuario.tipo !== 'comum') {
    $('#boxPlano').hidden = true;
    return;
  }
  $('#boxPlano').hidden = false;
  $('#pgErro').textContent = '';
  const u = E.usuario;
  if (u.treinador) {
    $('#planoAtual').innerHTML = `<p><strong>Acompanhamento ativo</strong> com o treinador <strong>${esc(u.treinador.nome)}</strong>.</p>`;
    $('#formPagamento').hidden = true;
    $('#btnCancelarPlano').hidden = false;
  } else {
    $('#planoAtual').innerHTML = '<p>Plano atual: <strong>Gratuito</strong> (use o Treinador Virtual ou contrate um treinador humano abaixo).</p>';
    $('#btnCancelarPlano').hidden = true;
    try {
      const lista = await api('GET', '/api/treinadores');
      if (!lista.length) {
        $('#planoAtual').innerHTML += '<p class="pequeno">Nenhum treinador cadastrado no sistema ainda.</p>';
        $('#formPagamento').hidden = true;
      } else {
        $('#pgTreinador').innerHTML = lista.map(t => `<option value="${t.id}">${esc(t.nome)}</option>`).join('');
        $('#formPagamento').hidden = false;
      }
    } catch (e) {
      $('#pgErro').textContent = e.message;
    }
  }
}

$('#formPagamento').addEventListener('submit', async e => {
  e.preventDefault();
  $('#pgErro').textContent = '';
  try {
    E = await api('POST', '/api/pagamento', {
      plano: 'treinador',
      treinadorId: +$('#pgTreinador').value,
      cartao: {
        nome: $('#pgNome').value.trim(),
        numero: $('#pgNumero').value,
        validade: $('#pgValidade').value.trim(),
        cvv: $('#pgCvv').value.trim()
      }
    });
    $('#formPagamento').reset();
    render();
    await carregarPlano();
    aviso('Pagamento simulado aprovado! Treinador vinculado.');
  } catch (err) {
    $('#pgErro').textContent = err.message;
  }
});

$('#btnCancelarPlano').addEventListener('click', async () => {
  try {
    E = await api('POST', '/api/plano/cancelar');
    render();
    await carregarPlano();
    aviso('Acompanhamento cancelado.');
  } catch (err) {
    aviso(err.message);
  }
});

$('#pgNumero').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 16);
  e.target.value = d.replace(/(.{4})/g, '$1 ').trim();
});
$('#pgValidade').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 4);
  e.target.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
});

/* ===== Chatbot (Treinador Virtual) ===== */
function addMsg(texto, quem = 'bot') {
  const div = document.createElement('div');
  div.className = 'msg ' + quem;
  div.textContent = texto;
  $('#chatMsgs').appendChild(div);
  $('#chatMsgs').scrollTop = $('#chatMsgs').scrollHeight;
}

function renderPassoChat() {
  const resp = $('#chatResp');
  resp.innerHTML = '';
  if (chatPasso >= chatRoteiro.length) {
    addMsg('Aplicando suas preferências e montando sua ficha...');
    api('POST', '/api/chatbot/aplicar', chatRespostas)
      .then(res => {
        const msg = res.mensagem;
        delete res.mensagem;
        E = res;
        render();
        addMsg(msg);
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = 'Refazer conversa';
        btn.onclick = () => iniciarChat(true);
        resp.appendChild(btn);
        const ir = document.createElement('a');
        ir.className = 'btn fantasma';
        ir.href = '#treino';
        ir.textContent = 'Ver minha ficha';
        resp.appendChild(ir);
      })
      .catch(err => {
        addMsg('Erro: ' + err.message);
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.textContent = 'Tentar novamente';
        btn.onclick = () => iniciarChat(true);
        resp.appendChild(btn);
      });
    return;
  }

  const p = chatRoteiro[chatPasso];
  addMsg(p.pergunta);

  if (p.opcoes) {
    p.opcoes.forEach(op => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn';
      b.textContent = op.t;
      b.onclick = () => {
        addMsg(op.t, 'user');
        chatRespostas[p.id] = op.v;
        chatPasso++;
        renderPassoChat();
      };
      resp.appendChild(b);
    });
  } else if (p.numero) {
    const box = document.createElement('div');
    box.className = 'chat-num';
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = p.numero.min;
    inp.max = p.numero.max;
    inp.step = p.numero.step;
    inp.placeholder = E?.usuario?.peso ? `Atual: ${E.usuario.peso} kg` : 'Peso em kg';

    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'btn';
    ok.textContent = 'Enviar';
    ok.onclick = () => {
      const v = inp.value.trim();
      if (v) {
        const num = +v;
        if (!(num >= p.numero.min && num <= p.numero.max)) {
          aviso(`Informe um valor entre ${p.numero.min} e ${p.numero.max}.`);
          return;
        }
        addMsg(num + ' kg', 'user');
        chatRespostas[p.id] = num;
      } else {
        addMsg('Manter peso atual', 'user');
      }
      chatPasso++;
      renderPassoChat();
    };

    const pular = document.createElement('button');
    pular.type = 'button';
    pular.className = 'btn fantasma';
    pular.textContent = 'Pular';
    pular.onclick = () => {
      addMsg('Manter peso atual', 'user');
      chatPasso++;
      renderPassoChat();
    };

    box.append(inp, ok, pular);
    resp.appendChild(box);
  }
}

async function iniciarChat(forcar = false) {
  if (!E || !E.usuario) return;
  if (E.usuario.treinador) {
    $('#chatMsgs').innerHTML = '';
    $('#chatResp').innerHTML = '';
    addMsg(`Você já possui acompanhamento ativo com ${E.usuario.treinador.nome}. Os ajustes da sua ficha são feitos pelo seu treinador.`);
    return;
  }
  if (!forcar && $('#chatMsgs').children.length > 0) return;
  $('#chatMsgs').innerHTML = '';
  $('#chatResp').innerHTML = '';
  chatRespostas = {};
  chatPasso = 0;
  try {
    const data = await api('GET', '/api/chatbot');
    chatRoteiro = data.roteiro || [];
    addMsg(data.saudacao);
    renderPassoChat();
  } catch (err) {
    addMsg(err.message);
  }
}

/* ===== Área do Treinador ===== */
async function carregarAlunos() {
  const box = $('#listaAlunos');
  box.innerHTML = '<p class="suave">Carregando alunos...</p>';
  try {
    const lista = await api('GET', '/api/treinador/alunos');
    if (!lista.length) {
      box.innerHTML = '<div class="painel"><p class="suave">Nenhum aluno vinculado ainda. Quando um usuário contratar você na área de perfil, ele aparecerá aqui.</p></div>';
      return;
    }
    const objMap = { perder: 'Perder peso', ganhar: 'Ganhar massa', manter: 'Manter a saúde' };
    box.innerHTML = lista.map(a => `<a class="item" href="#aluno/${a.id}">
      <span class="check">→</span>
      <span><strong>${esc(a.nome || a.email)}</strong>
        <small>${esc(a.email)}${a.peso ? ` · ${a.peso} kg · Objetivo: ${objMap[a.objetivo] || a.objetivo}` : ' · Perfil incompleto'}</small>
      </span>
    </a>`).join('');
  } catch (err) {
    box.innerHTML = `<p class="erro">${esc(err.message)}</p>`;
  }
}

function cancelarEdicaoEx() {
  $('#exId').value = '';
  $('#exTitulo').textContent = 'Adicionar exercício';
  $('#btnExSalvar').textContent = 'Adicionar exercício';
  $('#btnExCancelar').hidden = true;
  $('#formEx').reset();
  $('#exKcal').value = 30;
}

function renderDetalheAluno(det) {
  alunoDetalhe = det;
  const a = det.aluno, f = det.ficha, r = det.resumo;
  $('#alNome').textContent = a.nome || a.email;
  $('#alResumo').textContent = r
    ? `Hoje: água ${r.aguaMl}/${r.metaAgua} ml · calorias ${r.consumo}/${r.metaKcal} kcal · treinos ${r.exFeitos}/${r.exTotal} · sono ${r.sono} pts`
    : 'Aluno ainda não preencheu os dados iniciais de perfil.';

  $('#dNome').value = a.nome || '';
  $('#dPeso').value = a.peso || '';
  $('#dAltura').value = a.altura || '';
  $('#dIdade').value = a.idade || '';
  $('#dSexo').value = a.sexo || 'f';
  $('#dAtividade').value = a.atividade || 'moderado';
  $('#dObjetivo').value = a.objetivo || 'manter';

  $('#fTitulo').value = f.titulo || '';
  $('#fFoco').value = f.foco || '';
  $('#fFreq').value = f.frequencia || 3;
  $('#fObs').value = f.observacoes || '';

  cancelarEdicaoEx();

  const gruposHtml = det.grupos.map(g => {
    const itens = g.exercicios.length
      ? g.exercicios.map(ex => `<div class="ex-linha">
          <div>
            <strong>${esc(ex.nome)}</strong>
            <small>${esc(ex.info)} · ${ex.kcal} kcal${ex.video ? ' · Com vídeo' : ''}</small>
          </div>
          <div class="acoes">
            <button type="button" class="btn fantasma" data-edit-ex="${esc(ex.id)}" data-grupo="${esc(g.id)}">Editar</button>
            <button type="button" class="btn fantasma" data-del-ex="${esc(ex.id)}">Remover</button>
          </div>
        </div>`).join('')
      : '<p class="suave pequeno">Nenhum exercício neste grupo.</p>';
    return `<div class="bloco"><h3>${esc(g.nome)}</h3>${itens}</div>`;
  }).join('');
  $('#alExercicios').innerHTML = gruposHtml;
}

async function abrirAluno(id) {
  alunoAtual = id;
  try {
    const det = await api('GET', `/api/treinador/alunos/${id}`);
    renderDetalheAluno(det);
  } catch (err) {
    aviso(err.message);
    location.hash = '#alunos';
  }
}

$('#formAlDados').addEventListener('submit', async e => {
  e.preventDefault();
  if (!alunoAtual) return;
  try {
    const det = await api('PUT', `/api/treinador/alunos/${alunoAtual}/dados`, {
      nome: $('#dNome').value.trim(),
      peso: +$('#dPeso').value,
      altura: +$('#dAltura').value,
      idade: +$('#dIdade').value,
      sexo: $('#dSexo').value,
      atividade: $('#dAtividade').value,
      objetivo: $('#dObjetivo').value
    });
    renderDetalheAluno(det);
    aviso('Dados do aluno atualizados!');
  } catch (err) {
    aviso(err.message);
  }
});

$('#formAlFicha').addEventListener('submit', async e => {
  e.preventDefault();
  if (!alunoAtual) return;
  try {
    const det = await api('PUT', `/api/treinador/alunos/${alunoAtual}/ficha`, {
      titulo: $('#fTitulo').value.trim(),
      foco: $('#fFoco').value.trim(),
      frequencia: +$('#fFreq').value,
      observacoes: $('#fObs').value.trim()
    });
    renderDetalheAluno(det);
    aviso('Ficha salva para o aluno!');
  } catch (err) {
    aviso(err.message);
  }
});

$('#formEx').addEventListener('submit', async e => {
  e.preventDefault();
  if (!alunoAtual) return;
  const exId = $('#exId').value;
  const payload = {
    grupo: $('#exGrupo').value,
    nome: $('#exNome').value.trim(),
    info: $('#exInfo').value.trim(),
    kcal: +$('#exKcal').value,
    video: $('#exVideo').value.trim()
  };
  try {
    const det = exId
      ? await api('PUT', `/api/treinador/alunos/${alunoAtual}/exercicios/${encodeURIComponent(exId)}`, payload)
      : await api('POST', `/api/treinador/alunos/${alunoAtual}/exercicios`, payload);
    renderDetalheAluno(det);
    aviso(exId ? 'Exercício atualizado!' : 'Exercício adicionado!');
  } catch (err) {
    aviso(err.message);
  }
});

$('#btnExCancelar').addEventListener('click', cancelarEdicaoEx);

/* ===== Eventos Gerais ===== */
document.addEventListener('click', async e => {
  const a = e.target.closest('[data-agua]');
  if (a) return acao('POST', '/api/agua', { ml: +a.dataset.agua }, +a.dataset.agua > 0 ? `+${a.dataset.agua} ml registrados` : 'Último registro desfeito');

  const delRef = e.target.closest('[data-del-ref]');
  if (delRef) {
    return acao('DELETE', `/api/nutricao/refeicoes/${encodeURIComponent(delRef.dataset.delRef)}`, null, 'Refeição removida');
  }

  const m = e.target.closest('[data-ref],[data-ex]');
  if (m) {
    const vaiConcluir = m.dataset.feito !== '1';
    const ehRef = !!m.dataset.ref;
    const rotulo = ehRef ? (m.dataset.bloco || 'Refeição') : (m.dataset.nome || 'Exercício');
    const msg = ehRef
      ? (vaiConcluir ? `Refeição "${rotulo}" concluída! Painel e calorias atualizados.` : `Marcação de "${rotulo}" desfeita.`)
      : (vaiConcluir ? `Exercício "${rotulo}" concluído! Painel e gastos atualizados.` : `Conclusão de "${rotulo}" desfeita.`);
    return acao('POST', '/api/marcar', { tipo: ehRef ? 'ref' : 'ex', item: m.dataset.ref || m.dataset.ex, feito: vaiConcluir }, msg);
  }

  const ed = e.target.closest('[data-edit-ex]');
  if (ed && alunoDetalhe) {
    const g = alunoDetalhe.grupos.find(x => x.id === ed.dataset.grupo);
    const ex = g && g.exercicios.find(x => x.id === ed.dataset.editEx);
    if (ex) {
      $('#exId').value = ex.id;
      $('#exGrupo').value = g.id;
      $('#exNome').value = ex.nome;
      $('#exInfo').value = ex.info;
      $('#exKcal').value = ex.kcal;
      $('#exVideo').value = ex.video || '';
      $('#exTitulo').textContent = 'Editar exercício';
      $('#btnExSalvar').textContent = 'Salvar alterações';
      $('#btnExCancelar').hidden = false;
      $('#formEx').scrollIntoView({ behavior: 'smooth' });
    }
    return;
  }

  const del = e.target.closest('[data-del-ex]');
  if (del && alunoAtual) {
    try {
      const det = await api('DELETE', `/api/treinador/alunos/${alunoAtual}/exercicios/${encodeURIComponent(del.dataset.delEx)}`);
      renderDetalheAluno(det);
      aviso('Exercício removido.');
    } catch (err) {
      aviso(err.message);
    }
  }
});

['sDeitar', 'sLevantar'].forEach(id => $('#' + id).addEventListener('change', () =>
  acao('PUT', '/api/sono', { deitar: $('#sDeitar').value, levantar: $('#sLevantar').value })));

$('#aTipo').addEventListener('change', () => {
  const ehTreinador = $('#aTipo').value === 'treinador';
  $('#lblNome').hidden = !ehTreinador;
  $('#aNome').required = ehTreinador;
});

async function autenticar(rotaApi) {
  $('#aErro').textContent = '';
  try {
    const body = { email: $('#aEmail').value, senha: $('#aSenha').value };
    if (rotaApi === 'registro') {
      body.tipo = $('#aTipo').value;
      if (body.tipo === 'treinador') body.nome = $('#aNome').value.trim();
    }
    const j = await api('POST', '/api/' + rotaApi, body);
    token = j.token;
    localStorage.setItem('vs:token', token);
    await carregar();
  } catch (e) {
    $('#aErro').textContent = e.message;
  }
}
$('#formEntrar').addEventListener('submit', e => { e.preventDefault(); autenticar('login'); });
$('#btnCriar').addEventListener('click', () => autenticar('registro'));
$('#btnSair').addEventListener('click', e => { e.preventDefault(); sair(); });

$('#formPerfil').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    E = await api('PUT', '/api/perfil', {
      nome: $('#pNome').value.trim(),
      peso: +$('#pPeso').value,
      altura: +$('#pAltura').value,
      idade: +$('#pIdade').value,
      sexo: $('#pSexo').value,
      atividade: $('#pAtividade').value,
      objetivo: $('#pObjetivo').value
    });
    render();
    location.hash = '#dashboard';
    await rota();
  } catch (err) {
    aviso(err.message);
  }
});

function sair() {
  token = null;
  E = null;
  alunoAtual = null;
  alunoDetalhe = null;
  $('#chatMsgs').innerHTML = '';
  $('#chatResp').innerHTML = '';
  $('#seloTipo').hidden = true;
  localStorage.removeItem('vs:token');
  $('#aSenha').value = '';
  location.hash = '';
  rota();
}

/* ===== Rotas ===== */
async function rota() {
  const raw = location.hash.slice(1);
  let tela = raw;
  let param = null;

  if (!token || !E) {
    tela = 'entrar';
  } else if (E.usuario && E.usuario.tipo === 'treinador') {
    if (raw.startsWith('aluno/')) {
      tela = 'aluno';
      param = raw.split('/')[1];
    } else {
      tela = 'alunos';
    }
  } else if (!E.usuario) {
    tela = 'perfil';
  } else {
    if (tela === 'chat' && E.usuario.treinador) tela = 'dashboard';
    if (!['dashboard', 'nutricao', 'treino', 'chat', 'perfil'].includes(tela)) tela = 'dashboard';
  }

  $$('.tela').forEach(s => s.hidden = s.id !== tela);

  const ehTreinador = E && E.usuario && E.usuario.tipo === 'treinador';
  const temTreinador = E && E.usuario && !!E.usuario.treinador;

  $$('#barra a').forEach(a => {
    const papel = a.dataset.papel;
    let visivel = false;
    if (papel === 'treinador') visivel = !!ehTreinador;
    else if (papel === 'livre') visivel = !ehTreinador && !temTreinador;
    else visivel = !ehTreinador;
    a.hidden = !visivel;
    const alvo = a.getAttribute('href').slice(1);
    a.classList.toggle('ativo', alvo === tela || (alvo === 'alunos' && tela === 'aluno'));
  });

  $('#barra').hidden = ['entrar', 'perfil'].includes(tela);
  $('#fab').hidden = ehTreinador || ['entrar', 'perfil', 'chat', 'alunos', 'aluno'].includes(tela);
  $('#btnPerfil').hidden = ehTreinador || !(E && E.usuario) || tela === 'perfil';
  $('#btnSair').hidden = !token;

  if (tela === 'perfil' && E && E.usuario && !ehTreinador) {
    const u = E.usuario;
    $('#pNome').value = u.nome;
    $('#pPeso').value = u.peso;
    $('#pAltura').value = u.altura;
    $('#pIdade').value = u.idade;
    $('#pSexo').value = u.sexo;
    $('#pAtividade').value = u.atividade;
    $('#pObjetivo').value = u.objetivo;
    await carregarPlano();
  } else if (tela === 'chat') {
    await iniciarChat();
  } else if (tela === 'alunos') {
    await carregarAlunos();
  } else if (tela === 'aluno' && param) {
    await abrirAluno(param);
  }

  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', rota);
setInterval(() => {
  if (E && E.usuario && E.usuario.tipo === 'comum' && E.dia && E.dia.data !== hojeSP()) {
    carregar().catch(() => {});
  }
}, 30000);

(async () => {
  if (token) {
    try {
      await carregar();
      return;
    } catch (_) {}
  }
  await rota();
})();
})();
