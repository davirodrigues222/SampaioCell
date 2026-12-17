import type { Metadata } from "next";
import Link from "next/link";
import { LegalBody, LegalSection, StoreIdentity } from "@/components/legal-page";
import { PageHeader } from "@/components/page-header";
import { store } from "@/lib/store-info";

export const metadata: Metadata = {
  title: "Termos de uso",
  description: "Regras para usar o site da Sampaio Cell, fazer pedidos, trocas, devoluções e serviços de assistência técnica.",
};

export default function TermsPage() {
  return (
    <>
      <PageHeader
        title="Termos de uso"
        description="As regras do site, dos pedidos e da assistência técnica, em linguagem simples."
        crumbs={[{ href: "/", label: "Início" }, { label: "Termos de uso" }]}
      />
      <LegalBody
        intro={
          <p>
            Ao usar este site ou fazer um pedido com a {store.name}, você concorda com estes termos. Eles seguem as leis
            brasileiras, em especial o Código de Defesa do Consumidor (CDC), e nada aqui tira direitos que a lei garante a você.
          </p>
        }
      >
        <LegalSection id="quem-somos" title="1. Quem somos">
          <StoreIdentity />
        </LegalSection>

        <LegalSection id="produtos" title="2. Produtos, preços e estoque">
          <ul>
            <li>Os preços estão em reais (R$) e podem mudar sem aviso. Vale o preço mostrado no momento do pedido.</li>
            <li>O estoque é atualizado pela loja, mas pode acabar entre o pedido e a confirmação. Se isso acontecer, avisamos você e, se já tiver pago, devolvemos o valor integral.</li>
            <li>As fotos mostram o produto da forma mais fiel possível, mas cor e detalhes podem variar um pouco conforme a tela.</li>
            <li>Se houver um erro evidente de preço ou de descrição, entramos em contato antes de concluir a venda.</li>
          </ul>
        </LegalSection>

        <LegalSection id="pedidos" title="3. Como funcionam os pedidos pelo site">
          <ul>
            <li>Ao finalizar a sacola, o pedido é registrado no nosso sistema e você escolhe entre pagar pelo site (quando disponível) ou combinar tudo pelo WhatsApp.</li>
            <li>No <strong>pagamento pelo site</strong>, o pedido é confirmado quando o Mercado Pago aprova o pagamento. Depois, você envia a confirmação pelo WhatsApp para combinar a retirada. Se escolheu receber em casa, a entrega já está paga.</li>
            <li>No <strong>pedido pelo WhatsApp</strong>, ele só está confirmado depois que a loja responde e combina com você o pagamento e a entrega.</li>
            <li>Em Fortaleza e Região Metropolitana, você pode retirar na loja ou pedir um Uber Flash (ou serviço parecido) para buscar. O custo e a contratação desse transporte são por sua conta.</li>
            <li><strong>Receber em casa</strong> (quando disponível): para endereços próximos à loja, o site calcula o frete antes do pagamento e ele é cobrado junto com o pedido. A loja chama um entregador da Uber no horário de funcionamento. Confira bem o endereço e esteja no local para receber: se a entrega não puder ser feita, o pacote volta para a loja e combinamos com você uma nova entrega, que pode ter outro frete.</li>
            <li>Para outras cidades, o frete e o prazo são combinados pelo WhatsApp antes do pagamento.</li>
            <li>Podemos cancelar um pedido sem custo para você, por exemplo se o produto acabar. Se você já tiver pago, devolvemos o valor integral.</li>
          </ul>
        </LegalSection>

        <LegalSection id="pagamento" title="4. Pagamento">
          <p>
            Você pode pagar pelo site, com Pix ou cartão, na página segura do <strong>Mercado Pago</strong> (quando disponível), ou combinar o pagamento com a loja (Pix, cartão ou dinheiro). <strong>Este site não recebe nem guarda dados de cartão.</strong> Pagamentos no cartão são processados pelo Mercado Pago ou pela operadora da maquininha, nunca por este site.
          </p>
        </LegalSection>

        <LegalSection id="trocas" title="5. Trocas, devoluções e arrependimento">
          <ul>
            <li>
              <strong>Compra feita fora da loja física</strong> (pelo site ou WhatsApp, com entrega): você pode desistir em até <strong>7 dias</strong> após
              receber o produto, sem precisar explicar o motivo (art. 49 do CDC). Devolvemos o valor pago, inclusive o frete de envio. Pedimos que o produto volte com a embalagem e os acessórios.
            </li>
            <li>
              <strong>Produto com defeito</strong>: você tem até <strong>90 dias</strong> após o recebimento para reclamar (art. 26 do CDC). Analisamos o produto e,
              se o defeito não for resolvido em até 30 dias, você escolhe entre a troca, o dinheiro de volta ou um abatimento no preço (art. 18 do CDC).
            </li>
            <li>
              <strong>Compra feita na loja física, sem defeito</strong>: a lei não obriga a troca nesse caso. Se a loja oferecer a troca, as condições são informadas no momento da compra.
            </li>
            <li>Para pedir troca ou devolução, fale com a gente pelo WhatsApp e tenha em mãos o número do pedido ou o comprovante.</li>
          </ul>
        </LegalSection>

        <LegalSection id="assistencia" title="6. Assistência técnica">
          <ul>
            <li>Ao deixar um aparelho, você recebe o número da ordem de serviço (OS). Anotamos o defeito informado e os acessórios deixados junto (capinha, chip, carregador etc.).</li>
            <li>Depois da análise, informamos o orçamento. <strong>Nenhum conserto é feito sem a sua aprovação.</strong></li>
            <li>
              Os serviços têm <strong>no mínimo 90 dias de garantia</strong>, contados da entrega (o prazo do seu está no comprovante da OS). Ela cobre o serviço feito e as peças trocadas. A garantia não cobre
              defeitos novos causados por queda, contato com líquidos, mau uso ou abertura do aparelho por outra pessoa.
            </li>
            <li>Recomendamos fazer backup dos seus dados e retirar o chip e o cartão de memória antes de deixar o aparelho.</li>
            <li>
              Você acompanha o conserto em <Link href="/assistencia#consultar-os" className="font-semibold text-accent underline">Consultar conserto</Link>, com o
              número da OS e os 4 últimos dígitos do telefone cadastrado.
            </li>
          </ul>
        </LegalSection>

        <LegalSection id="uso" title="7. Uso do site">
          <ul>
            <li>Não use o site para enviar informações falsas, fazer pedidos em nome de outra pessoa sem autorização ou tentar acessar áreas restritas.</li>
            <li>Textos, fotos, logotipo e marca da {store.name} não podem ser copiados para uso comercial sem autorização.</li>
            <li>Marcas de fabricantes citadas nos produtos pertencem aos seus donos e aparecem só para identificar os produtos.</li>
          </ul>
        </LegalSection>

        <LegalSection id="dados" title="8. Seus dados">
          <p>
            Como usamos os dados que você informa está explicado na nossa{" "}
            <Link href="/privacidade" className="font-semibold text-accent underline">Política de privacidade</Link>.
          </p>
        </LegalSection>

        <LegalSection id="mudancas" title="9. Mudanças nestes termos">
          <p>
            Podemos atualizar estes termos quando o site ou a forma de atender mudar. A data no topo da página mostra a última
            atualização. Pedidos já feitos seguem os termos da data em que foram feitos.
          </p>
        </LegalSection>

        <LegalSection id="contato" title="10. Dúvidas">
          <p>Qualquer dúvida sobre estes termos, fale com a gente pelo WhatsApp {store.phoneDisplay} ou na loja.</p>
        </LegalSection>
      </LegalBody>
    </>
  );
}
