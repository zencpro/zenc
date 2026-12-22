import { DPO_EMAIL } from "../company";
import type { LegalDocument } from "../types";

export const privacyDocument: LegalDocument = {
  kind: "privacy",
  title: "Política de Privacidade",
  version: "2026-12-22",
  sections: [
    {
      id: "quem-somos",
      title: "1. Quem somos",
      paragraphs: [
        "A Zenc é uma plataforma de agendamento para estabelecimentos do setor de beleza.",
        "Esta Política explica como tratamos dados pessoais de clientes, profissionais e donos de estabelecimentos, em conformidade com a Lei Geral de Proteção de Dados (Lei 13.709/2018, \"LGPD\").",
      ],
    },
    {
      id: "papeis",
      title: "2. Quem decide sobre os seus dados (controlador e operador)",
      paragraphs: [
        "A Zenc é CONTROLADORA dos dados da sua conta e do seu perfil (nome, e-mail, telefone, apelido, foto e aceites de documentos), dos registros de acesso e segurança e dos dados de erros do aplicativo.",
        "Quando você agenda um serviço, seu nome, telefone e e-mail são compartilhados com o estabelecimento escolhido. Esse estabelecimento passa a ser CONTROLADOR dos seus registros de atendimento (agendamentos, observações, histórico). Nesse caso a Zenc atua como OPERADORA, tratando os dados somente conforme as instruções do estabelecimento (art. 39 da LGPD).",
        "Sua conta é uma conta Zenc, única para todos os estabelecimentos. Somente donos e profissionais ficam ligados a um único estabelecimento.",
        "O nome e o telefone da sua conta só você altera. O estabelecimento vê os dois quando o seu cadastro nele está confirmado (seção 5.1).",
      ],
    },
    {
      id: "dados",
      title: "3. Quais dados tratamos",
      paragraphs: [
        "Conta e perfil: nome, apelido, e-mail, telefone, foto, idioma e preferências de notificação.",
        "Ligação com cadastros de estabelecimentos: por qual contato a ligação foi feita, quando, o que o estabelecimento havia digitado e as trocas e tentativas de telefone.",
        "Agendamentos: serviço, profissional, data e horário, status, observações registradas pelo estabelecimento e histórico de recorrências.",
        "Notificações: tokens de notificação do seu aparelho ou navegador, necessários para enviar lembretes e avisos.",
        "Dados técnicos: endereço IP, data e hora de acesso, tipo de aparelho e navegador, e relatórios de erro.",
        "Não pedimos dados de saúde. Caso você ou o estabelecimento escrevam informações desse tipo nas observações de um atendimento, o estabelecimento é o responsável por esse registro (art. 11 da LGPD).",
      ],
    },
    {
      id: "finalidades-bases",
      title: "4. Para que usamos os dados e em qual base legal",
      paragraphs: [
        "Executar o contrato (art. 7º, V): criar e manter a conta, permitir agendar, remarcar e cancelar, enviar lembretes e avisos do serviço. É a base principal.",
        "Cumprir obrigação legal (art. 7º, II): guardar registros de acesso pelo prazo exigido pelo Marco Civil da Internet e atender ordens de autoridades.",
        "Legítimo interesse (art. 7º, IX): segurança, prevenção a fraudes e abusos, e medição de erros para corrigir falhas, sempre respeitando seus direitos.",
        "Não vendemos seus dados e não os usamos para publicidade de terceiros.",
      ],
    },
    {
      id: "compartilhamento",
      title: "5. Com quem compartilhamos",
      paragraphs: [
        "Com o estabelecimento em que você agenda ou que já tem o seu cadastro: nome, telefone, e-mail, foto e dados do agendamento, nas condições da seção 5.1.",
        "Com operadores que prestam serviços à Zenc, listados na seção 6, sob contrato e apenas para os fins descritos aqui.",
        "Com autoridades, quando houver obrigação legal ou ordem judicial.",
      ],
    },
    {
      id: "vinculo",
      title: "5.1. Quando o cadastro feito por um estabelecimento é ligado à sua conta",
      paragraphs: [
        "Um estabelecimento pode cadastrar você e marcar horários antes de você ter uma conta, ou sem você usar o aplicativo. Ligamos esse cadastro à sua conta em dois casos: quando o e-mail dele é o seu e-mail confirmado, ou quando o telefone dele é o telefone da sua conta e o seu e-mail está confirmado. Pelo telefone, sem que alguém do estabelecimento tenha visto o seu nome antes, só ligamos se o primeiro nome que o estabelecimento digitou for o primeiro nome ou o apelido da sua conta; um sobrenome igual não basta. Isso acontece quando o estabelecimento agenda, vende um pacote ou cria um plano para você, quando você entra no aplicativo e quando você troca o telefone. Você é avisado.",
        "Qualquer estabelecimento que digite o seu telefone ou e-mail completo fica sabendo que existe uma conta Zenc e vê o primeiro nome e a inicial do sobrenome, e nada mais. Se a equipe escolher a sua conta nessa consulta, o cadastro fica com esse primeiro nome e a inicial e com o contato que ela digitou.",
        "Em cada estabelecimento, um número de telefone pertence a um único cliente. Se o número é o da sua conta Zenc, o estabelecimento só pode usá-lo escolhendo a sua conta; quem divide o telefone com você, como um filho, é cadastrado sem telefone. Antes de cadastrar um número, a equipe do estabelecimento precisa buscá-lo: se for o da sua conta, ela vê o primeiro nome e a inicial do sobrenome, como em qualquer consulta, dentro do mesmo limite.",
        "Essas consultas são limitadas e registradas: cada estabelecimento pode fazer até 30 dessas consultas por hora e 100 por dia. Guardamos quem consultou, quando, se havia uma conta e um código derivado do telefone ou e-mail consultado (não o telefone nem o e-mail), por até 30 dias. Quando o seu nome parcial é mostrado para um cadastro, guardamos a quem por até 1 dia.",
        "A sua foto só aparece para o estabelecimento depois que a ligação é confirmada.",
        "O que você vê: se a ligação foi pelo e-mail, todo o histórico. Se foi só pelo telefone, o que ainda vai acontecer e o que está em aberto; o histórico anterior fica só com o estabelecimento.",
        "O que o estabelecimento vê: até a ligação ser confirmada, o cadastro continua com o nome e os contatos que ele mesmo digitou. Ele fica sabendo que existe uma conta e vê apenas o primeiro nome e a inicial do sobrenome (por exemplo, \"Marina A.\"). A ligação é confirmada quando você agenda nele ou comparece a um atendimento. Na ligação só por telefone em que ninguém da equipe conferiu o seu nome, somente quando um atendimento que você marcou é concluído. Depois disso, ele passa a ver o nome e o telefone da sua conta.",
        "Na ligação só por telefone em que ninguém da equipe conferiu o seu nome, até a confirmação, você vê os horários, pacotes e planos que o estabelecimento criou, mas não os cancela, remarca, usa nem troca pelo aplicativo: fale com o estabelecimento. O que você mesmo marca é seu, e pode ser cancelado e remarcado normalmente.",
        "Não reconheço: em um item criado por um estabelecimento, você pode tocar em \"Não reconheço\". Ele sai da sua conta; se você nunca agendou por conta própria naquele estabelecimento, sai tudo o que ele registrou para você. O estabelecimento não recebe aviso, mas o registro fica marcado como não reconhecido, e ele não é ligado de novo à sua conta automaticamente.",
        "Ao criar uma conta com um telefone, o aplicativo avisa se ele já está em outra conta. Para evitar abusos, contamos essas consultas por hora, com um código derivado do endereço IP (não o endereço), e guardamos as contagens por até 7 dias.",
        `Use sempre o seu próprio telefone. O número é o que liga os cadastros à sua conta: com o número de outra pessoa você poderia ver os horários dela, e os seus não chegariam. Cada número vale para uma conta só, e há limite de trocas (1 por dia e 3 em 30 dias) e de tentativas com números já usados (3 por dia). Se o seu número estiver em outra conta, escreva para ${DPO_EMAIL}.`,
      ],
    },
    {
      id: "operadores-transferencia",
      title: "6. Operadores e transferência internacional",
      paragraphs: [
        "Usamos: Supabase (banco de dados e autenticação), Cloudflare (hospedagem e rede), Resend (envio de e-mails), Sentry (monitoramento de erros) e os serviços de notificação push da Expo, do Google, da Apple e da Mozilla.",
        "Alguns desses operadores armazenam ou processam dados fora do Brasil. Essa transferência internacional (art. 33 da LGPD) é feita com salvaguardas contratuais e apenas para as finalidades desta Política.",
      ],
    },
    {
      id: "retencao",
      title: "7. Por quanto tempo guardamos",
      paragraphs: [
        "Conta e perfil: até você excluir a conta. Ao excluir, seus dados pessoais são removidos e o histórico de atendimentos é anonimizado, para que o estabelecimento preserve seus registros financeiros sem identificar você. Um cadastro que ainda não tinha sido confirmado volta a ser só do estabelecimento, com o que ele mesmo digitou.",
        "Registros de acesso: 6 (seis) meses, conforme o art. 15 do Marco Civil da Internet (Lei 12.965/2014).",
        "Dados de erros: o mínimo necessário para corrigir a falha, em geral até 90 dias.",
        "Registros de atendimento: pelo prazo definido pelo estabelecimento controlador.",
      ],
    },
    {
      id: "seguranca",
      title: "8. Segurança",
      paragraphs: [
        "Adotamos medidas técnicas e administrativas para proteger os dados (arts. 46 e 47 da LGPD): conexão criptografada, controle de acesso por papel, isolamento entre estabelecimentos e cópias de segurança.",
        "Nenhum sistema é totalmente imune a falhas. Se algo acontecer, seguimos a seção 13.",
      ],
    },
    {
      id: "cookies",
      title: "9. Cookies",
      paragraphs: [
        "Usamos apenas o cookie de sessão, em .zencpro.app, necessário para manter você conectado. Não usamos cookies de análise nem de publicidade, por isso não exibimos aviso de cookies.",
      ],
    },
    {
      id: "direitos",
      title: "10. Seus direitos",
      paragraphs: [
        "Você pode, a qualquer momento (arts. 18 e 19 da LGPD): confirmar que tratamos seus dados, acessá-los, corrigi-los, pedir anonimização ou eliminação, portabilidade, informação sobre compartilhamento e revogar consentimentos.",
        "No aplicativo: edite seus dados em Conta, baixe uma cópia em Privacidade > Baixar meus dados e exclua a conta em Privacidade > Excluir minha conta. Donos de estabelecimento pedem o encerramento pelo e-mail da seção 12.",
        "Para dados de atendimento mantidos por um estabelecimento, o pedido também pode ser feito a ele.",
      ],
    },
    {
      id: "menores",
      title: "11. Crianças e adolescentes",
      paragraphs: [
        "Contas Zenc são para maiores de 18 anos. Menores de idade podem ser agendados por um responsável legal, que cria a própria conta e responde pelo agendamento (art. 14 da LGPD).",
      ],
    },
    {
      id: "encarregado",
      title: "12. Encarregado (DPO)",
      paragraphs: [
        `Para exercer direitos ou tirar dúvidas, escreva ao encarregado pela proteção de dados: ${DPO_EMAIL} (art. 41 da LGPD).`,
      ],
    },
    {
      id: "incidentes",
      title: "13. Incidentes de segurança",
      paragraphs: [
        "Se ocorrer um incidente que possa causar risco ou dano relevante, avisaremos a Autoridade Nacional de Proteção de Dados (ANPD) e os titulares afetados, nos termos do art. 48 da LGPD. Quando a Zenc atuar como operadora, avisaremos também o estabelecimento controlador, conforme o Contrato do Estabelecimento.",
      ],
    },
    {
      id: "alteracoes",
      title: "14. Alterações desta Política",
      paragraphs: [
        "Podemos atualizar esta Política. Cada versão tem uma data. Quando a mudança for relevante, pediremos que você aceite a nova versão antes de continuar usando o aplicativo (art. 8º, § 6º da LGPD).",
      ],
    },
  ],
};
