// Testes do motor. Usam um armazenamento de mentira (não tocam no localStorage)
// e um relógio de mentira: cada espera só termina quando o teste manda.

class ArmazenamentoFalso {
  constructor() { this.dados = {}; this.quebrado = false; }
  getItem(chave) { return chave in this.dados ? this.dados[chave] : null; }
  setItem(chave, valor) {
    if (this.quebrado) throw new Error('sem espaço');
    this.dados[chave] = valor;
  }
}

// Deixa as promessas que já terminaram seguirem em frente.
const respirar = () => new Promise((continuar) => setTimeout(continuar, 0));

function montar(armazenamento = new ArmazenamentoFalso()) {
  const esperas = [];
  const servico = new ServicoSimulado(armazenamento, () => new Promise((r) => esperas.push(r)));
  const fila = new Fila(servico, armazenamento);

  // Termina N esperas, uma de cada vez. Um caso completo usa 4:
  // ler, gerar, ida do envio, volta do envio.
  const passar = async (vezes = 1) => {
    for (let i = 0; i < vezes; i += 1) {
      const terminar = esperas.shift();
      if (terminar) terminar();
      await respirar();
    }
  };
  return { armazenamento, servico, fila, esperas, passar };
}

const estado = (fila, id) => fila.buscar(id) && fila.buscar(id).estado;
const salvo = (armazenamento) => JSON.parse(armazenamento.getItem(CHAVE_FILA));

function igual(obtido, esperado, oque) {
  if (obtido !== esperado) throw new Error(`${oque}: esperava ${esperado}, veio ${obtido}`);
}

const testes = {
  'processa um caso por vez, na ordem, sem duplicar': async () => {
    const { fila, servico, passar } = montar();
    fila.adicionar(['A', 'B']);
    fila.iniciar();
    igual(estado(fila, 'A'), 'lendo', 'A no começo');
    await passar(); igual(estado(fila, 'A'), 'gerando', 'A depois de ler');
    await passar(); igual(estado(fila, 'A'), 'enviando', 'A depois do PDF');
    igual(estado(fila, 'B'), 'pendente', 'B enquanto A é enviado');
    await passar(2);
    igual(estado(fila, 'A'), 'enviado', 'A no fim');
    await passar(4);
    igual(estado(fila, 'B'), 'enviado', 'B no fim');
    igual(fila.executando, false, 'executor parado');
    igual(servico.recebidos.map((r) => r.id).join(), 'A,B', 'ordem dos recebidos');
    igual(servico.contarDuplicados(), 0, 'duplicados');
  },

  'o contador de duplicados percebe um repetido': async () => {
    const { servico } = montar();
    servico.registrar({ id: 'A', tentativa: 1 });
    servico.registrar({ id: 'A', tentativa: 2 });
    igual(servico.contarDuplicados(), 1, 'duplicados');
  },

  'o mesmo caso não entra duas vezes no lote': async () => {
    const { fila } = montar();
    fila.adicionar(['A']);
    fila.adicionar(['A']);
    igual(fila.casos.length, 1, 'casos na fila');
  },

  'a tentativa já está gravada quando o envio começa': async () => {
    const { fila, servico, armazenamento, passar } = montar();
    let gravado = null;
    const enviarOriginal = servico.enviar.bind(servico);
    servico.enviar = (...dados) => {
      gravado = salvo(armazenamento).casos[0];
      return enviarOriginal(...dados);
    };
    fila.adicionar(['A']);
    fila.iniciar();
    await passar(2);
    igual(gravado.estado, 'enviando', 'estado gravado');
    igual(gravado.tentativas, 1, 'tentativas gravadas');
  },

  'se não consegue gravar, não envia': async () => {
    const { fila, servico, armazenamento, passar } = montar();
    let envios = 0;
    servico.enviar = async () => { envios += 1; };
    fila.adicionar(['A', 'B']);
    fila.iniciar();
    await passar();
    armazenamento.quebrado = true;
    await passar(6);
    igual(envios, 0, 'envios');
    igual(estado(fila, 'A'), 'falhou', 'A');
    igual(estado(fila, 'B'), 'pendente', 'B não chega a começar');
    igual(fila.executando, false, 'fila parada');
  },

  'documento não carrega: falhou, segue a fila e pode tentar de novo': async () => {
    const { fila, servico, passar } = montar();
    fila.adicionar(['A', 'B']);
    fila.problema = 'documento';
    fila.iniciar();
    await passar();
    igual(estado(fila, 'A'), 'falhou', 'A');
    igual(estado(fila, 'B'), 'lendo', 'B');
    await passar(4);
    igual(estado(fila, 'A'), 'falhou', 'A não volta sozinho');
    fila.tentarDeNovo('A');
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'A'), 'enviado', 'A depois de tentar de novo');
    igual(servico.contarDuplicados(), 0, 'duplicados');
  },

  'resposta perdida: requer conferência, nunca reenvia, consulta marca enviado': async () => {
    const { fila, servico, passar } = montar();
    fila.adicionar(['A']);
    fila.problema = 'resposta';
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'A'), 'conferir', 'A');
    fila.iniciar();
    fila.tentarDeNovo('A');
    await passar(4);
    igual(estado(fila, 'A'), 'conferir', 'A depois de insistir');
    fila.consultar('A');
    await passar();
    igual(estado(fila, 'A'), 'enviado', 'A depois da consulta');
    igual(servico.recebidos.length, 1, 'recebidos');
  },

  'conexão cai: requer conferência, consulta devolve para pendente e envia uma vez': async () => {
    const { fila, servico, passar } = montar();
    fila.adicionar(['A']);
    fila.problema = 'conexao';
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'A'), 'conferir', 'A');
    igual(servico.recebidos.length, 0, 'recebidos antes');
    fila.consultar('A');
    await passar();
    igual(estado(fila, 'A'), 'pendente', 'A depois da consulta');
    igual(fila.executando, false, 'não recomeça sozinha');
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'A'), 'enviado', 'A no fim');
    igual(servico.recebidos.length, 1, 'recebidos depois');
  },

  'consulta que dá erro mantém em conferência': async () => {
    const { fila, servico, passar } = montar();
    fila.adicionar(['A']);
    fila.problema = 'resposta';
    fila.iniciar();
    await passar(4);
    servico.consultar = async () => { throw new Error('fora do ar'); };
    await fila.consultar('A');
    igual(estado(fila, 'A'), 'conferir', 'A');
  },

  'dois cliques em Consultar fazem uma consulta só': async () => {
    const { fila, esperas, passar } = montar();
    fila.adicionar(['A']);
    fila.problema = 'resposta';
    fila.iniciar();
    await passar(4);
    fila.consultar('A');
    fila.consultar('A');
    igual(esperas.length, 1, 'consultas em andamento');
  },

  'recarregar lendo ou gerando volta para pendente, sem continuar sozinha': async () => {
    for (const passos of [0, 1]) {
      const antes = montar();
      antes.fila.adicionar(['A']);
      antes.fila.iniciar();
      await antes.passar(passos);
      const depois = montar(antes.armazenamento); // como se a página reabrisse
      await respirar();
      igual(estado(depois.fila, 'A'), 'pendente', `depois de ${passos} passo(s)`);
      igual(depois.fila.executando, false, 'executor');
      igual(depois.esperas.length, 0, 'trabalho em andamento');
    }
  },

  'recarregar enviando vira conferência, tenha chegado ou não': async () => {
    for (const [passos, esperado] of [[2, 'pendente'], [3, 'enviado']]) {
      const antes = montar();
      antes.fila.adicionar(['A']);
      antes.fila.iniciar();
      await antes.passar(passos); // 2 = ainda na ida; 3 = já chegou, falta a resposta
      const depois = montar(antes.armazenamento);
      igual(estado(depois.fila, 'A'), 'conferir', 'ao reabrir');
      igual(salvo(antes.armazenamento).casos[0].estado, 'conferir', 'gravado ao reabrir');
      depois.fila.consultar('A');
      await depois.passar();
      igual(estado(depois.fila, 'A'), esperado, 'depois da consulta');
      depois.fila.iniciar();
      await depois.passar(4);
      igual(depois.servico.recebidos.length, 1, 'recebidos');
      igual(depois.servico.contarDuplicados(), 0, 'duplicados');
    }
  },

  'pausar termina o caso atual e para': async () => {
    const { fila, passar } = montar();
    fila.adicionar(['A', 'B']);
    fila.iniciar();
    await passar();
    fila.pausar();
    await passar(6);
    igual(estado(fila, 'A'), 'enviado', 'A');
    igual(estado(fila, 'B'), 'pendente', 'B');
    igual(fila.executando, false, 'executor');
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'B'), 'enviado', 'B depois de continuar');
  },

  'iniciar duas vezes não cria dois executores': async () => {
    const { fila, servico, esperas, passar } = montar();
    fila.adicionar(['A', 'B']);
    fila.iniciar();
    fila.iniciar();
    igual(esperas.length, 1, 'trabalhos em andamento');
    await passar(8);
    igual(servico.recebidos.length, 2, 'recebidos');
  },

  'zerar em qualquer etapa: resposta antiga não muda nada': async () => {
    for (const passos of [0, 1, 2, 3]) {
      const { fila, servico, armazenamento, passar } = montar();
      fila.adicionar(['A', 'B']);
      fila.iniciar();
      await passar(passos);
      fila.zerar();
      fila.adicionar(['A']); // mesmo nome, rodada nova
      igual(fila.encerrando, true, 'executor antigo ainda encerrando');
      fila.iniciar();        // recusado: o antigo ainda não terminou
      igual(estado(fila, 'A'), 'pendente', 'A novo não começa ainda');
      await passar(4);
      igual(fila.executando, false, 'executor antigo terminou');
      igual(estado(fila, 'A'), 'pendente', `A novo, zerado no passo ${passos}`);
      igual(salvo(armazenamento).casos[0].estado, 'pendente', 'A gravado');
      igual(servico.recebidos.length, 0, 'recebidos depois de zerar');
      fila.iniciar();
      await passar(4);
      igual(estado(fila, 'A'), 'enviado', 'A novo no fim');
      igual(servico.recebidos.length, 1, 'recebidos no fim');
    }
  },

  'zerar durante uma consulta ignora a resposta dela': async () => {
    const { fila, passar } = montar();
    fila.adicionar(['A']);
    fila.problema = 'resposta';
    fila.iniciar();
    await passar(4);
    fila.consultar('A');
    fila.zerar();
    fila.adicionar(['A']);
    await passar();
    igual(estado(fila, 'A'), 'pendente', 'A novo');
  },

  'se não consegue zerar o serviço, não apaga a fila': async () => {
    const { fila, armazenamento } = montar();
    fila.adicionar(['A']);
    armazenamento.quebrado = true;
    fila.zerar();
    igual(estado(fila, 'A'), 'pendente', 'A continua');
  },

  'dados ilegíveis bloqueiam a fila até zerar': async () => {
    const armazenamento = new ArmazenamentoFalso();
    armazenamento.dados[CHAVE_FILA] = '{quebrado';
    const { fila } = montar(armazenamento);
    fila.adicionar(['A']);
    igual(fila.casos.length, 0, 'não aceita casos');
    igual(armazenamento.dados[CHAVE_FILA], '{quebrado', 'não escreve por cima');
    fila.zerar();
    fila.adicionar(['A']);
    igual(fila.casos.length, 1, 'aceita depois de zerar');
  },

  'serviço com dados ilegíveis não confirma nem recebe nada': async () => {
    const armazenamento = new ArmazenamentoFalso();
    armazenamento.dados[CHAVE_SERVICO] = '{quebrado';
    const { fila, passar } = montar(armazenamento);
    fila.adicionar(['A']);
    fila.iniciar();
    await passar(4);
    igual(estado(fila, 'A'), 'conferir', 'A');
    fila.consultar('A');
    await passar();
    igual(estado(fila, 'A'), 'conferir', 'A depois da consulta');
  },
};

async function rodarTestes() {
  const lista = document.getElementById('resultados');
  let falhas = 0;
  for (const [nome, teste] of Object.entries(testes)) {
    let texto = `Passou: ${nome}`;
    try {
      await teste();
    } catch (erro) {
      falhas += 1;
      texto = `FALHOU: ${nome}. ${erro.message}`;
    }
    const item = document.createElement('li');
    item.textContent = texto;
    lista.append(item);
  }
  const total = Object.keys(testes).length;
  document.getElementById('resumo').textContent = falhas === 0
    ? `Todos os ${total} testes passaram.`
    : `${falhas} de ${total} testes falharam.`;
}

rodarTestes();
