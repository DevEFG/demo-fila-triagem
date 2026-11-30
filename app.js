// TELA: mostra o estado da fila e repassa os cliques ao motor (fila.js).
// Nenhuma regra de envio fica aqui. Todo texto entra por textContent.

const CASOS = [
  ['Caso DEMO-001', 'Troca de endereço', 3, '02/03'],
  ['Caso DEMO-002', 'Segunda via de comprovante', 1, '02/03'],
  ['Caso DEMO-003', 'Correção de cadastro', 4, '03/03'],
  ['Caso DEMO-004', 'Pedido de informação', 2, '03/03'],
  ['Caso DEMO-005', 'Inclusão de anexo', 5, '03/03'],
  ['Caso DEMO-006', 'Revisão de valor', 3, '04/03'],
  ['Caso DEMO-007', 'Mudança de responsável', 2, '04/03'],
  ['Caso DEMO-008', 'Reagendamento', 1, '05/03'],
  ['Caso DEMO-009', 'Cancelamento de pedido', 2, '05/03'],
  ['Caso DEMO-010', 'Atualização de contato', 1, '05/03'],
  ['Caso DEMO-011', 'Conferência de recibo', 6, '06/03'],
  ['Caso DEMO-012', 'Prorrogação de prazo', 2, '06/03'],
  ['Caso DEMO-013', 'Reenvio de formulário', 3, '09/03'],
  ['Caso DEMO-014', 'Dúvida sobre atendimento', 1, '09/03'],
  ['Caso DEMO-015', 'Encerramento de pedido', 4, '10/03'],
].map(([id, assunto, documentos, desde]) => ({ id, assunto, documentos, desde }));

const ABAS = ['lote', 'conversas', 'registro'];

const porId = (id) => document.getElementById(id);
const dadosDe = (id) => CASOS.find((caso) => caso.id === id) || { assunto: '', documentos: 0 };

// Cria um elemento com classe e texto. textContent nunca interpreta HTML.
function criar(tag, classe = '', texto = '') {
  const elemento = document.createElement(tag);
  elemento.className = classe;
  elemento.textContent = texto;
  return elemento;
}

// Só troca o texto se mudou, para o leitor de tela não repetir à toa.
function escrever(id, texto) {
  const elemento = porId(id);
  if (elemento.textContent !== String(texto)) elemento.textContent = texto;
}

const contarDocumentos = (n) => `${n} ${n === 1 ? 'documento' : 'documentos'}`;
const escolhido = (nome) => document.querySelector(`input[name="${nome}"]:checked`).value;

// Cada espera da simulação usa o ritmo marcado na tela.
function esperar() {
  return new Promise((continuar) => setTimeout(continuar, Number(escolhido('ritmo'))));
}

function avisar(texto) {
  porId('aviso').textContent = texto;
  porId('aviso').hidden = texto === '';
}

let servico;
let fila;
let conversaAberta = null;   // id do caso mostrado na aba Conversas
const caixas = new Map();    // id do caso → caixa de marcar
const etiquetas = new Map(); // id do caso → texto "No lote" na lista
const linhas = new Map();    // id do caso → pedaços da linha no painel

// ---------- Lista de casos (lado esquerdo) ----------

function montarListaDeCasos() {
  for (const { id, assunto, documentos, desde } of CASOS) {
    const caixa = criar('input');
    caixa.type = 'checkbox';
    caixa.value = id;
    caixa.id = `caixa-${id}`;
    caixas.set(id, caixa);

    const rotulo = criar('label', 'caso-nome');
    rotulo.htmlFor = caixa.id;
    rotulo.append(criar('strong', '', id), criar('span', '', assunto));

    const etiqueta = criar('span', 'etiqueta');
    etiquetas.set(id, etiqueta);

    const celulas = [criar('td'), criar('td'), criar('td', 'extra', documentos), criar('td', 'extra', desde), criar('td')];
    celulas[0].append(caixa);
    celulas[1].append(rotulo);
    celulas[4].append(etiqueta);
    const linha = criar('tr');
    linha.append(...celulas);
    porId('lista-casos').append(linha);
  }
}

const caixasLivres = () => [...caixas.values()].filter((caixa) => !caixa.disabled);
const caixasMarcadas = () => caixasLivres().filter((caixa) => caixa.checked);

function desenharLista() {
  for (const [id, caixa] of caixas) {
    const naFila = fila.buscar(id);
    if (naFila) caixa.checked = false;
    caixa.disabled = Boolean(naFila) || fila.bloqueada;
    etiquetas.get(id).textContent = naFila ? ROTULOS[naFila.estado] : '';
    etiquetas.get(id).dataset.estado = naFila ? naFila.estado : '';
  }
  const livres = caixasLivres().length;
  const marcadas = caixasMarcadas().length;
  porId('marcar-todos').disabled = livres === 0;
  porId('marcar-todos').checked = livres > 0 && marcadas === livres;
  porId('montar').disabled = marcadas === 0;
  escrever('montar', marcadas > 0 ? `Preparar lote (${marcadas})` : 'Preparar lote');
}

// ---------- Painel: abas ----------

function abrirAba(nome) {
  for (const aba of ABAS) {
    const ativa = aba === nome;
    porId(`aba-${aba}`).setAttribute('aria-selected', String(ativa));
    porId(`aba-${aba}`).tabIndex = ativa ? 0 : -1; // Tab entra só na aba ativa
    porId(`parte-${aba}`).hidden = !ativa;
  }
}

function ligarAbas() {
  ABAS.forEach((nome, posicao) => {
    const aba = porId(`aba-${nome}`);
    aba.addEventListener('click', () => abrirAba(nome));
    aba.addEventListener('keydown', (evento) => { // setas trocam de aba
      const passo = { ArrowRight: 1, ArrowLeft: -1 }[evento.key];
      if (!passo) return;
      evento.preventDefault();
      const vizinha = ABAS[(posicao + passo + ABAS.length) % ABAS.length];
      abrirAba(vizinha);
      porId(`aba-${vizinha}`).focus();
    });
  });
  abrirAba('lote');
}

// ---------- Painel: lote ----------

function criarLinha(id) {
  const item = criar('li', 'linha');
  item.tabIndex = -1; // pode receber o foco quando o botão dela some

  const nome = criar('strong', 'linha-nome', id);
  const rotulo = criar('strong', 'linha-estado');

  // Quatro trechos; a linha da tentativa gravada fica entre o 2º e o 3º.
  const trilho = criar('div', 'trilho');
  trilho.setAttribute('aria-hidden', 'true');
  for (let i = 1; i <= 4; i += 1) trilho.append(criar('i'));

  const motivo = criar('span', 'linha-motivo');
  const botao = criar('button');
  botao.type = 'button';
  botao.addEventListener('click', () => {
    const { estado } = fila.buscar(id);
    if (estado === 'falhou') fila.tentarDeNovo(id);
    if (estado === 'conferir') fila.consultar(id);
    if (estado === 'enviado') abrirConversa(id);
  });

  item.append(nome, rotulo, trilho, motivo, botao);
  porId('lista-fila').append(item);
  return { item, rotulo, motivo, botao };
}

const TEXTO_DO_BOTAO = {
  falhou: 'Tentar de novo',
  conferir: 'Consultar assistente',
  enviado: 'Abrir conversa',
};

function desenharLinha(caso) {
  if (!linhas.has(caso.id)) linhas.set(caso.id, criarLinha(caso.id));
  const { item, rotulo, motivo, botao } = linhas.get(caso.id);
  const consultando = fila.consultando.has(caso.id);
  const texto = consultando ? 'Consultando…' : TEXTO_DO_BOTAO[caso.estado];
  const tinhaFoco = document.activeElement === botao;

  item.dataset.estado = caso.estado;
  rotulo.textContent = ROTULOS[caso.estado];
  motivo.textContent = caso.motivo;
  botao.textContent = texto || '';
  botao.setAttribute('aria-label', `${texto}: ${caso.id}`);
  botao.setAttribute('aria-disabled', String(consultando)); // mantém o foco no botão
  botao.hidden = !texto;
  if (tinhaFoco && botao.hidden) item.focus();
}

function desenharFila() {
  // Depois de zerar, some com as linhas que não existem mais.
  for (const [id, { item }] of linhas) {
    if (!fila.buscar(id)) {
      item.remove();
      linhas.delete(id);
    }
  }
  fila.casos.forEach(desenharLinha);
  porId('fila-vazia').hidden = fila.casos.length > 0;
}

// ---------- Painel: conversas ----------

function abrirConversa(id) {
  conversaAberta = id;
  abrirAba('conversas');
  desenharConversas();
  porId('conversa').focus();
}

// Só casos com envio confirmado têm conversa. As respostas são textos prontos.
function desenharConversas() {
  const enviados = fila.casos.filter((caso) => caso.estado === 'enviado').map((caso) => caso.id);
  if (!enviados.includes(conversaAberta)) conversaAberta = enviados[0] || null;

  escrever('aba-conversas', enviados.length > 0 ? `Conversas (${enviados.length})` : 'Conversas');
  porId('conversas-vazias').hidden = enviados.length > 0;
  porId('escolha-conversa').hidden = enviados.length === 0;

  // Refaz a lista de escolha só quando ela muda, para não fechar na mão de quem usa.
  const seletor = porId('conversa-atual');
  if ([...seletor.options].map((opcao) => opcao.value).join() !== enviados.join()) {
    seletor.replaceChildren(...enviados.map((id) => {
      const opcao = criar('option', '', id);
      opcao.value = id;
      return opcao;
    }));
  }
  if (conversaAberta) seletor.value = conversaAberta;
  desenharMensagens(conversaAberta);
}

function desenharMensagens(id) {
  const conversa = porId('conversa');
  if (conversa.dataset.caso === (id || '')) return; // já está na tela
  conversa.dataset.caso = id || '';
  conversa.setAttribute('aria-label', id ? `Conversa do ${id}` : 'Conversa');
  conversa.replaceChildren();
  if (!id) return;

  const { assunto, documentos } = dadosDe(id);
  const pedido = criar('div', 'mensagem minha');
  pedido.append(
    criar('strong', '', 'Painel'),
    criar('span', 'anexo', `${id.replace('Caso ', '')}.pdf (${contarDocumentos(documentos)})`),
    criar('span', '', 'Resuma este caso e diga o que conferir.'),
  );
  const resposta = criar('div', 'mensagem');
  resposta.append(
    criar('strong', '', 'Assistente simulado'),
    criar('span', '', `Recebi um PDF com ${contarDocumentos(documentos)}. Assunto: ${assunto}. Confira se os dados do pedido batem com os documentos antes de responder.`),
  );
  const nota = criar('p', 'dica', 'Resposta pronta, escrita para a demo. Enviado não significa analisado: uma pessoa confere.');
  conversa.append(pedido, resposta, nota);
}

// ---------- Resto da tela ----------

function textoDaSituacao() {
  const pendentes = fila.contar('pendente');
  if (fila.bloqueada) return 'Bloqueada: dados salvos ilegíveis';
  if (fila.encerrando) return 'Encerrando a execução anterior…';
  if (fila.pausaPedida) return 'Pausando: terminando o caso atual…';
  if (fila.executando) return 'Processando um caso por vez';
  if (pendentes > 0) return `Parada, ${pendentes} pendente(s)`;
  return fila.casos.length > 0 ? 'Parada, nada pendente' : 'Parada';
}

function desenharEventos() {
  const itens = [...fila.eventos].reverse().map(({ hora, texto }) => {
    const item = criar('li');
    item.append(criar('time', '', hora), criar('span', '', texto));
    return item;
  });
  porId('lista-eventos').replaceChildren(...itens);
}

function desenharBotoes() {
  const jaComecou = fila.casos.some((caso) => caso.estado !== 'pendente' || caso.motivo);
  escrever('iniciar', jaComecou ? 'Continuar' : 'Iniciar');

  // Ao desabilitar o botão que tem o foco, passa o foco para um vizinho.
  const foco = document.activeElement;
  porId('iniciar').disabled = fila.executando || fila.bloqueada || fila.contar('pendente') === 0;
  porId('pausar').disabled = !fila.executando || fila.pausaPedida || fila.encerrando;
  if (foco === porId('iniciar') && foco.disabled) porId('pausar').focus();
  if (foco === porId('pausar') && foco.disabled) porId('situacao').focus();
}

function desenhar() {
  desenharLista();
  desenharFila();
  desenharConversas();
  desenharEventos();
  desenharBotoes();
  escrever('n-enviados', fila.contar('enviado'));
  escrever('n-atencao', fila.contar('falhou', 'conferir'));
  escrever('n-recebidos', servico.recebidos.length);
  escrever('n-duplicados', servico.contarDuplicados());
  escrever('situacao', textoDaSituacao());
  document.querySelector(`input[name="problema"][value="${fila.problema || ''}"]`).checked = true;
}

// ---------- Ligação dos botões ----------

function ligarBotoes() {
  porId('montar').addEventListener('click', () => {
    fila.adicionar(caixasMarcadas().map((caixa) => caixa.value));
    porId('iniciar').focus();
  });
  porId('marcar-todos').addEventListener('change', (evento) => {
    for (const caixa of caixasLivres()) caixa.checked = evento.target.checked;
    desenharLista();
  });
  porId('lista-casos').addEventListener('change', desenharLista);
  porId('iniciar').addEventListener('click', () => fila.iniciar());
  porId('pausar').addEventListener('click', () => fila.pausar());
  porId('recarregar').addEventListener('click', () => location.reload());
  porId('zerar').addEventListener('click', () => {
    fila.zerar();
    abrirAba('lote');
  });
  porId('conversa-atual').addEventListener('change', (evento) => {
    conversaAberta = evento.target.value;
    desenharConversas();
  });
  porId('problemas').addEventListener('change', (evento) => {
    fila.problema = evento.target.value || null;
  });
}

// ---------- Começo ----------

function abrirDemo() {
  // Alguns navegadores bloqueiam o acesso ao localStorage já na leitura.
  let armazenamento;
  try {
    armazenamento = window.localStorage;
  } catch (erro) {
    avisar('Seu navegador bloqueou o armazenamento local. Sem ele, a demo não envia nada.');
    return;
  }
  servico = new ServicoSimulado(armazenamento, esperar);
  fila = new Fila(servico, armazenamento);
  fila.aoMudar = desenhar;
  montarListaDeCasos();
  ligarAbas();
  ligarBotoes();
  porId('demo').disabled = false;
  avisar('');
  desenhar();
}

// Duas abas abertas seriam dois executores. O navegador oferece uma trava que
// só uma aba segura por vez (Web Locks). Esta aba a segura até fechar.
async function abrirComTrava() {
  const demora = setTimeout(() => {
    avisar('A demo já está aberta em outra aba. Feche a outra para usar esta.');
  }, 500);
  try {
    await navigator.locks.request('demo-fila-triagem', () => {
      clearTimeout(demora);
      abrirDemo();
      return new Promise(() => {}); // nunca termina: a trava fica com esta aba
    });
  } catch (erro) {
    clearTimeout(demora);
    console.error(erro);
    avisar('Não foi possível abrir a demo com segurança neste navegador. Tente um navegador atualizado.');
  }
}

abrirComTrava();
