# Fila de triagem

Demonstração de um painel lateral que prepara um lote de casos, um por vez, e envia cada PDF para uma conversa separada com um assistente simulado. A fila não envia o mesmo caso duas vezes, mesmo com falha no meio. O sistema é inventado, os dados são fictícios e nada sai do navegador.

É uma página comum que imita a organização de uma extensão: lista à esquerda, painel à direita. Não é uma extensão instalável.

## O problema

Uma ferramenta lê documentos, gera um PDF e envia para outro sistema. Se a conexão cai durante o envio, ela não sabe se o PDF chegou. Reenviar sem conferir pode duplicar. Dar por enviado pode perder o caso.

## Como funciona

| Estado | O que significa |
| --- | --- |
| Pendente | Espera a vez |
| Lendo documentos, Gerando PDF | Preparo; nada foi enviado |
| Enviando | A tentativa já está gravada e o envio começou |
| Enviado | O serviço confirmou |
| Falhou | Erro antes do envio; pode tentar de novo |
| Requer conferência | Erro durante o envio; só uma consulta ao serviço resolve |

A consulta leva a dois caminhos: se o caso chegou, vira "enviado"; se não chegou, volta para "pendente" e espera o clique em Continuar.

Arquivos:

- `fila.js`: o motor, com os estados e as regras. Não conhece a tela.
- `servico.js`: imita o sistema externo e provoca as falhas.
- `app.js`: a tela. `index.html` e `estilo.css` completam.
- `testes.html` e `testes.js`: testes do motor, que rodam ao abrir a página.

## Decisões

- **Gravar antes de enviar.** Se a página fechar no meio, a gravação mostra que houve uma tentativa. Se não der para gravar, o envio não acontece.
- **Erro no envio é dúvida.** Qualquer erro nessa etapa pede conferência. A fila segue com os outros casos.
- **Recarregar não continua sozinho.** Quem estava lendo ou gerando volta para pendente. Quem estava enviando vai para conferência.
- **Um executor por vez.** Dentro da página, a variável `executando` impede o segundo. Entre abas, a trava do navegador (Web Locks) deixa só uma aba usar a demo.
- **Zerar troca a rodada.** Cada execução guarda o número da rodada em que nasceu. Depois de cada espera, compara com o atual; se mudou, ignora a resposta. O serviço faz o mesmo antes de registrar um recebimento. O executor antigo termina antes de um novo começar.
- **O serviço aceita repetidos.** Se ele descartasse, o placar mostraria 0 mesmo com erro na fila.
- **Dados ilegíveis bloqueiam.** Se o que está salvo não puder ser lido, a fila não adivinha: só volta depois de zerar.

## Limites

- A leitura, o PDF e o envio são simulados com esperas. As respostas do assistente são textos prontos; nenhuma IA é chamada.
- A consulta do serviço simulado é sempre exata. Em um sistema real, um envio atrasado poderia chegar depois da consulta; seria preciso um identificador único que o próprio serviço recusasse se viesse repetido.
- O envio simulado sempre termina. Um sistema real precisaria de tempo limite.
- Os dados ficam no `localStorage` deste navegador. Quem apagar ou editar esses dados à mão quebra a garantia.
- Precisa de um navegador com Web Locks (versões de 2022 em diante). Sem isso, a demo não abre.

## Como abrir

Dê dois cliques em `index.html`. Não precisa instalar nada. Para ver os testes, abra `testes.html`.

## Como foi feito

Feito com assistência de IA, do zero, a partir de uma descrição das regras. A organização em lista e painel lateral é inspirada em uma ferramenta em que trabalhei no estágio. O código, o visual e os dados são novos: nada foi copiado de sistema real.
