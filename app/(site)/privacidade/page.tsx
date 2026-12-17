import type { Metadata } from "next";
import Link from "next/link";
import { LegalBody, LegalSection, StoreIdentity } from "@/components/legal-page";
import { PageHeader } from "@/components/page-header";
import { store } from "@/lib/store-info";

export const metadata: Metadata = {
  title: "Política de privacidade",
  description: "Quais dados a Sampaio Cell coleta, para que usa, com quem compartilha e como você exerce seus direitos (LGPD).",
};

export default function PrivacyPage() {
  return (
    <>
      <PageHeader
        title="Política de privacidade"
        description="Quais dados pedimos, para que usamos e como você controla as suas informações."
        crumbs={[{ href: "/", label: "Início" }, { label: "Privacidade" }]}
      />
      <LegalBody
        intro={
          <p>
            A {store.name} pede só os dados necessários para atender você. Esta política explica como tratamos esses dados, de
            acordo com a Lei Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018).
          </p>
        }
      >
        <LegalSection id="responsavel" title="1. Quem cuida dos seus dados">
          <p>A responsável pelos seus dados (controladora) é:</p>
          <StoreIdentity />
          <p>Para qualquer assunto sobre seus dados, o canal de atendimento é o nosso WhatsApp.</p>
        </LegalSection>

        <LegalSection id="coleta" title="2. Quais dados coletamos">
          <ul>
            <li>
              <strong>Ao fazer um pedido pelo site:</strong> nome, número de WhatsApp, cidade (para envios), os produtos escolhidos e o valor.
            </li>
            <li>
              <strong>Ao deixar um aparelho na assistência:</strong> nome, telefone, marca e modelo do aparelho, o defeito informado, os acessórios deixados junto, o
              orçamento e a forma de pagamento. Se você quiser informar, também anotamos o CPF ou CNPJ, o IMEI ou número de série e a senha de desbloqueio. Registramos
              ainda o estado do aparelho na entrada, com um checklist (tela, câmeras, bateria etc.) e fotos.
            </li>
            <li>
              <strong>Ao pedir um produto em falta:</strong> o produto e, se você quiser, nome e telefone, para avisarmos quando chegar.
            </li>
            <li>
              <strong>Ao pedir um orçamento de conserto:</strong> nome, WhatsApp, modelo do aparelho, serviço e a sua resposta. O link do orçamento mostra só o seu primeiro nome e para de funcionar em 90 dias.
            </li>
            <li>
              <strong>Ao conversar pelo WhatsApp:</strong> as mensagens e o número que você usa para falar com a gente.
            </li>
            <li>
              <strong>Dados técnicos de acesso:</strong> como em qualquer site, o servidor registra automaticamente informações como endereço IP, data e hora do acesso e tipo de navegador.
            </li>
          </ul>
          <p>
            <strong>Pelo site, não pedimos CPF nem dados de cartão.</strong> O endereço só é pedido se você escolher receber em casa. Para outras cidades, ele é combinado pelo WhatsApp. Na
            assistência, o CPF é opcional e serve só para identificar você no comprovante da ordem de serviço.
          </p>
        </LegalSection>

        <LegalSection id="navegador" title="3. O que fica guardado no seu aparelho">
          <ul>
            <li>A sua <strong>sacola de compras</strong> e a <strong>preferência de tema</strong> (claro ou escuro) ficam guardadas só no seu navegador, para não se perderem quando você fecha a página. Esses dados não são enviados para a loja enquanto você não finaliza o pedido.</li>
            <li>Você pode apagar tudo limpando os dados do site nas configurações do navegador.</li>
            <li><strong>Não usamos cookies de propaganda nem ferramentas de rastreamento ou estatística de visitas.</strong></li>
          </ul>
        </LegalSection>

        <LegalSection id="uso" title="4. Para que usamos os dados">
          <ul>
            <li><strong>Atender o seu pedido ou conserto:</strong> confirmar, separar, entregar, consertar e dar garantia. É a execução do que você contratou (LGPD, art. 7º, V).</li>
            <li><strong>Senha do aparelho:</strong> usada só para testar o aparelho antes e depois do conserto. Ela não é impressa no comprovante.</li>
            <li><strong>Checklist e fotos de entrada:</strong> mostram como o aparelho chegou, o que protege você e a loja em caso de dúvida e na garantia.</li>
            <li><strong>Falar com você</strong> sobre o pedido, o orçamento ou o andamento do conserto, pelo WhatsApp.</li>
            <li><strong>Cumprir obrigações legais</strong>, como registros de vendas exigidos pela legislação fiscal e de defesa do consumidor (art. 7º, II).</li>
            <li><strong>Manter o site seguro</strong>, prevenindo fraudes e acessos indevidos (legítimo interesse, art. 7º, IX).</li>
          </ul>
          <p><strong>Não vendemos seus dados</strong> e não usamos seus dados para propaganda de outras empresas.</p>
        </LegalSection>

        <LegalSection id="compartilhamento" title="5. Com quem os dados são compartilhados">
          <p>Usamos alguns serviços de outras empresas para o site funcionar. Eles recebem só o necessário para prestar o serviço:</p>
          <ul>
            <li><strong>Supabase:</strong> banco de dados onde ficam os pedidos, as ordens de serviço e as fotos dos aparelhos.</li>
            <li><strong>Mercado Pago:</strong> quando você paga pelo site, recebe os produtos, o valor e um código do pedido. Os dados que você digita na página de pagamento vão direto para ele, e nós recebemos as informações do pagamento (situação, valor e forma).</li>
            <li><strong>Vercel:</strong> hospedagem do site.</li>
            <li><strong>WhatsApp (Meta):</strong> quando você envia a mensagem do pedido ou fala com a gente por lá.</li>
            <li><strong>Google Maps:</strong> o mapa da loja (na página inicial, em Sobre e em Contato) é carregado do Google, que pode coletar dados de acesso conforme a política dele.</li>
            <li><strong>Uber:</strong> se você escolher receber em casa, recebe o endereço para calcular o frete e, depois do pagamento, o nome, o telefone, o endereço e os produtos do pedido, para o entregador fazer a entrega.</li>
            <li><strong>Transportadora</strong>, quando houver envio para outra cidade: nome e endereço de entrega.</li>
          </ul>
          <p>
            Alguns desses serviços guardam dados em servidores fora do Brasil. Nesses casos, escolhemos empresas que adotam
            medidas de proteção compatíveis com a LGPD. Também podemos fornecer dados a autoridades quando a lei exigir.
          </p>
        </LegalSection>

        <LegalSection id="guarda" title="6. Por quanto tempo guardamos">
          <ul>
            <li>Pedidos e ordens de serviço ficam guardados pelo tempo necessário para a garantia e pelo prazo exigido pela legislação fiscal e de defesa do consumidor (em geral, até 5 anos).</li>
            <li>A <strong>senha do aparelho é apagada</strong> do sistema assim que a ordem de serviço é encerrada (aparelho entregue, sem conserto ou cancelado).</li>
            <li>As fotos do aparelho ficam guardadas junto com a ordem de serviço, pelo mesmo prazo.</li>
            <li>Depois disso, os dados são apagados ou anonimizados (sem como identificar você).</li>
          </ul>
        </LegalSection>

        <LegalSection id="seguranca" title="7. Segurança">
          <p>
            O acesso aos pedidos e às ordens de serviço é restrito à equipe da loja, com login e senha, e a conexão com o site é
            criptografada. As fotos dos aparelhos ficam em um armazenamento privado, que só a equipe acessa. A consulta pública de conserto mostra só o aparelho, o
            andamento, os recados da loja, o valor do orçamento e o prazo de garantia, e exige o número da OS e os 4 últimos dígitos do telefone cadastrado. Ela
            nunca mostra seu nome, telefone, CPF, IMEI, senha ou fotos.
          </p>
        </LegalSection>

        <LegalSection id="direitos" title="8. Seus direitos">
          <p>Pela LGPD (art. 18), você pode pedir a qualquer momento:</p>
          <ul>
            <li>confirmação de que tratamos seus dados e acesso a eles;</li>
            <li>correção de dados incompletos ou errados;</li>
            <li>anonimização, bloqueio ou eliminação de dados desnecessários;</li>
            <li>eliminação dos seus dados, exceto os que a lei nos obriga a guardar;</li>
            <li>informação sobre com quem compartilhamos seus dados;</li>
            <li>portabilidade dos dados para outro fornecedor.</li>
          </ul>
          <p>
            Para isso, fale com a gente pelo WhatsApp {store.phoneDisplay}. Respondemos o mais rápido possível. Se não ficar
            satisfeito, você também pode procurar a Autoridade Nacional de Proteção de Dados (ANPD).
          </p>
        </LegalSection>

        <LegalSection id="mudancas" title="9. Mudanças nesta política">
          <p>
            Se mudarmos a forma de tratar seus dados, esta página será atualizada e
            a data no topo mudará. Veja também os nossos <Link href="/termos" className="font-semibold text-accent underline">Termos de uso</Link>.
          </p>
        </LegalSection>
      </LegalBody>
    </>
  );
}
