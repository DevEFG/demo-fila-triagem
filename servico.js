// SERVIÇO SIMULADO: faz o papel do sistema externo que receberia os PDFs.
// Nada sai do navegador. Os "recebimentos" ficam no localStorage.
//
// Ele NÃO descarta repetidos de propósito: se a fila enviasse um caso duas
// vezes, o contador de duplicados da tela mostraria o erro.

const CHAVE_SERVICO = 'demo-fila-triagem:servico';

class ServicoSimulado {
  // "armazenamento" é o localStorage (ou uma imitação, nos testes).
  // "esperar" é uma função que devolve uma promessa: simula a demora da rede.
  constructor(armazenamento, esperar) {
    this.armazenamento = armazenamento;
    this.esperar = esperar;
    this.versao = 0;       // muda a cada "zerar"
    this.recebidos = [];
    this.ilegivel = false; // se não dá para ler os dados, não aceita nada
    try {
      const texto = armazenamento.getItem(CHAVE_SERVICO);
      const dados = texto === null ? [] : JSON.parse(texto);
      if (!Array.isArray(dados)) throw new Error('formato inesperado');
      this.recebidos = dados;
    } catch (erro) {
      this.ilegivel = true;
    }
  }

  // --- Preparo: acontece antes do envio, então errar aqui é seguro. ---

  async lerDocumentos(problema) {
    await this.esperar();
    if (problema === 'documento') throw new Error('um documento não carregou');
  }

  async gerarPdf() {
    await this.esperar(); // a demo só simula a espera, não cria um PDF de verdade
  }

  // --- Envio: depois que começa, um erro não diz se o caso chegou ou não. ---

  async enviar(id, tentativa, problema) {
    const versao = this.versao;

    await this.esperar(); // ida: o pedido está a caminho
    if (versao !== this.versao) throw new Error('o serviço foi zerado no meio do envio');
    if (problema === 'conexao') throw new Error('a conexão caiu');

    this.registrar({ id, tentativa }); // a partir daqui o serviço tem o caso

    await this.esperar(); // volta: a resposta está a caminho
    if (problema === 'resposta') throw new Error('a resposta se perdeu');
  }

  registrar(recebimento) {
    if (this.ilegivel) throw new Error('o serviço não conseguiu ler seus dados');
    const novaLista = [...this.recebidos, recebimento];
    this.armazenamento.setItem(CHAVE_SERVICO, JSON.stringify(novaLista));
    this.recebidos = novaLista;
  }

  async consultar(id) {
    await this.esperar();
    if (this.ilegivel) throw new Error('o serviço não conseguiu ler seus dados');
    return this.recebidos.some((recebimento) => recebimento.id === id);
  }

  contarDuplicados() {
    const diferentes = new Set(this.recebidos.map((recebimento) => recebimento.id));
    return this.recebidos.length - diferentes.size;
  }

  // Devolve true se conseguiu apagar. Só mexe na memória depois de gravar.
  zerar() {
    try {
      this.armazenamento.setItem(CHAVE_SERVICO, '[]');
    } catch (erro) {
      return false;
    }
    this.versao += 1; // envios que estavam a caminho deixam de valer
    this.recebidos = [];
    this.ilegivel = false;
    return true;
  }
}
