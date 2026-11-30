// MOTOR DA FILA: decide o que acontece com cada caso. Não conhece a tela.
//
// Caminho normal:  pendente → lendo → gerando → enviando → enviado
// Erro antes do envio:  falhou   (nada saiu, pode tentar de novo)
// Erro durante o envio: conferir (talvez tenha chegado; só uma consulta resolve)

const CHAVE_FILA = 'demo-fila-triagem:fila';
const LIMITE_EVENTOS = 80;

const ROTULOS = {
  pendente: 'Pendente',
  lendo: 'Lendo documentos',
  gerando: 'Gerando PDF',
  enviando: 'Enviando',
  enviado: 'Enviado',
  falhou: 'Falhou',
  conferir: 'Requer conferência',
};

class Fila {
  constructor(servico, armazenamento, aoMudar = () => {}) {
    this.servico = servico;
    this.armazenamento = armazenamento;
    this.aoMudar = aoMudar;      // a tela usa isto para se redesenhar
    this.casos = [];
    this.eventos = [];
    this.problema = null;        // problema que o visitante pediu para provocar
    this.consultando = new Set();
    this.executando = false;     // a trava: só existe um executor por vez
    this.pausaPedida = false;
    this.rodada = 0;             // muda a cada "zerar"; desliga respostas antigas
    this.rodadaDoExecutor = 0;
    this.bloqueada = false;      // dados salvos ilegíveis: só "zerar" libera
    this.recuperar();
  }

  // ---------- Gravar e recuperar ----------

  gravar() {
    if (this.bloqueada) return false; // não escreve por cima do que não entendeu
    try {
      const dados = { casos: this.casos, eventos: this.eventos };
      this.armazenamento.setItem(CHAVE_FILA, JSON.stringify(dados));
      return true;
    } catch (erro) {
      return false;
    }
  }

  // Roda ao abrir a página. Arruma o que ficou no meio, mas não continua sozinha.
  recuperar() {
    let dados;
    try {
      dados = JSON.parse(this.armazenamento.getItem(CHAVE_FILA));
      if (dados === null) return; // primeira visita
      const casosValidos = dados.casos.every((caso) => caso.id && ROTULOS[caso.estado]);
      if (!casosValidos || !Array.isArray(dados.eventos)) throw new Error('formato inesperado');
    } catch (erro) {
      this.bloqueada = true;
      this.registrar('Não foi possível ler os dados salvos. Zere a demo para usar de novo.');
      return;
    }

    this.casos = dados.casos;
    this.eventos = dados.eventos;
    for (const caso of this.casos) {
      if (caso.estado === 'lendo' || caso.estado === 'gerando') {
        this.mudar(caso, 'pendente', 'a página foi recarregada antes do envio');
      } else if (caso.estado === 'enviando') {
        this.mudar(caso, 'conferir', 'a página foi recarregada durante o envio');
      }
    }
  }

  // ---------- Ajudantes ----------

  registrar(texto) {
    this.eventos.push({ hora: new Date().toLocaleTimeString('pt-BR'), texto });
    this.eventos = this.eventos.slice(-LIMITE_EVENTOS);
  }

  // Muda o estado e grava. Devolve false se não conseguiu gravar.
  mudar(caso, estado, motivo = '') {
    caso.estado = estado;
    caso.motivo = motivo;
    this.registrar(`${caso.id}: ${ROTULOS[estado]}${motivo ? ` (${motivo})` : ''}`);
    const gravou = this.gravar();
    this.aoMudar();
    return gravou;
  }

  buscar(id) {
    return this.casos.find((caso) => caso.id === id);
  }

  contar(...estados) {
    return this.casos.filter((caso) => estados.includes(caso.estado)).length;
  }

  // Depois de zerar, o executor antigo ainda pode estar esperando uma resposta.
  get encerrando() {
    return this.executando && this.rodadaDoExecutor !== this.rodada;
  }

  // Devolve o problema pedido se ele for um dos tipos desta etapa, e o desliga.
  usarProblema(...tipos) {
    if (!tipos.includes(this.problema)) return null;
    const problema = this.problema;
    this.problema = null;
    return problema;
  }

  // ---------- Comandos do visitante ----------

  adicionar(ids) {
    if (this.bloqueada) return;
    const novos = ids.filter((id) => !this.buscar(id));
    if (novos.length === 0) return;
    for (const id of novos) {
      this.casos.push({ id, estado: 'pendente', motivo: '', tentativas: 0 });
    }
    this.registrar(`${novos.length} caso(s) no lote`);
    this.gravar();
    this.aoMudar();
  }

  async iniciar() {
    if (this.executando || this.bloqueada) return;
    this.executando = true;
    this.pausaPedida = false;
    this.rodadaDoExecutor = this.rodada;
    this.aoMudar();
    try {
      await this.rodar(this.rodada);
    } finally {
      this.executando = false;
      this.pausaPedida = false;
      this.aoMudar();
    }
  }

  pausar() {
    if (!this.executando || this.pausaPedida || this.encerrando) return;
    this.pausaPedida = true; // quem obedece é o laço de rodar(), entre um caso e outro
    this.registrar('Pausa pedida: o caso atual termina e a fila para');
    this.gravar();
    this.aoMudar();
  }

  tentarDeNovo(id) {
    const caso = this.buscar(id);
    if (caso && caso.estado === 'falhou') {
      this.mudar(caso, 'pendente', 'nova tentativa pedida');
    }
  }

  // Única saída de "requer conferência": perguntar ao serviço.
  async consultar(id) {
    const rodada = this.rodada;
    const caso = this.buscar(id);
    if (!caso || caso.estado !== 'conferir' || this.consultando.has(id)) return;

    this.consultando.add(id);
    this.aoMudar();
    let chegou = null;
    try {
      chegou = await this.servico.consultar(id);
    } catch (erro) {
      // sem resposta: continua em conferência
    }
    if (rodada !== this.rodada) return; // zeraram enquanto a consulta rodava

    this.consultando.delete(id);
    if (chegou === true) this.mudar(caso, 'enviado', 'a consulta confirmou que chegou');
    else if (chegou === false) this.mudar(caso, 'pendente', 'a consulta mostrou que não chegou');
    else this.mudar(caso, 'conferir', 'a consulta não funcionou');
  }

  // O serviço é zerado primeiro: se algo der errado no meio, sobra uma fila
  // antiga com o serviço vazio, e isso não gera duplicado.
  zerar() {
    if (!this.servico.zerar()) {
      this.registrar('Não foi possível zerar a demo');
      this.aoMudar();
      return;
    }
    this.rodada += 1; // qualquer resposta da rodada anterior será ignorada
    this.bloqueada = false;
    this.casos = [];
    this.eventos = [];
    this.problema = null;
    this.consultando.clear();
    this.registrar('Demo zerada');
    this.gravar();
    this.aoMudar();
  }

  // ---------- Execução ----------

  async rodar(rodada) {
    while (rodada === this.rodada && !this.pausaPedida) {
      const proximo = this.casos.find((caso) => caso.estado === 'pendente');
      if (!proximo) return;
      await this.processar(proximo, rodada);
    }
  }

  async processar(caso, rodada) {
    // Depois de cada espera é preciso perguntar: ainda estamos na mesma rodada?
    const zeraram = () => rodada !== this.rodada;

    // 1. Preparo. Se der erro aqui, nada foi enviado.
    let erro = null;
    try {
      this.mudar(caso, 'lendo');
      await this.servico.lerDocumentos(this.usarProblema('documento'));
      if (zeraram()) return;
      this.mudar(caso, 'gerando');
      await this.servico.gerarPdf();
    } catch (e) {
      erro = e;
    }
    if (zeraram()) return;
    if (erro) {
      this.mudar(caso, 'falhou', erro.message);
      return;
    }

    // 2. Grava a tentativa ANTES de enviar. Sem gravação, sem envio.
    caso.tentativas += 1;
    if (!this.mudar(caso, 'enviando', `tentativa ${caso.tentativas} gravada`)) {
      caso.tentativas -= 1;
      this.pausaPedida = true; // se uma gravação falhou, a próxima também deve falhar
      this.mudar(caso, 'falhou', 'não foi possível gravar a tentativa; nada foi enviado');
      return;
    }

    // 3. Envio. Qualquer erro aqui significa "não sabemos se chegou".
    try {
      await this.servico.enviar(caso.id, caso.tentativas, this.usarProblema('resposta', 'conexao'));
    } catch (e) {
      erro = e;
    }
    if (zeraram()) return;
    if (erro) this.mudar(caso, 'conferir', erro.message);
    else this.mudar(caso, 'enviado');
  }
}
