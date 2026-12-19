// Adapted from Onto's test/hermit verifier (Apache License 2.0).
import java.nio.file.Files;
import java.nio.file.Path;
import org.semanticweb.HermiT.ReasonerFactory;
import org.semanticweb.owlapi.apibinding.OWLManager;
import org.semanticweb.owlapi.formats.TurtleDocumentFormat;
import org.semanticweb.owlapi.io.FileDocumentSource;
import org.semanticweb.owlapi.model.IRI;
import org.semanticweb.owlapi.model.OWLOntologyLoaderConfiguration;

public final class HermitCheck {
    public static void main(String[] args) throws Exception {
        try (var files = Files.list(Path.of("."))) {
            for (Path file : files.filter(p -> p.toString().endsWith(".ttl")).sorted().toList()) {
                Files.writeString(Path.of(file + ".result"), check(file));
            }
        }
    }

    private static String check(Path file) throws Exception {
        var manager = OWLManager.createOWLOntologyManager();
        var input = new FileDocumentSource(file.toFile(), new TurtleDocumentFormat());
        var ontology = manager.loadOntologyFromOntologyDocument(input, new OWLOntologyLoaderConfiguration());
        var query = Files.readAllLines(Path.of(file + ".query"));
        if (query.size() != 2) throw new IllegalArgumentException("Expected two IRIs");
        var factory = manager.getOWLDataFactory();
        var individual = factory.getOWLNamedIndividual(IRI.create(query.get(0)));
        var type = factory.getOWLClass(IRI.create(query.get(1)));
        if (!ontology.containsEntityInSignature(individual) || !ontology.containsEntityInSignature(type)) {
            throw new IllegalArgumentException("Query absent from ontology");
        }
        var reasoner = new ReasonerFactory().createReasoner(ontology);
        try {
            if (!reasoner.isConsistent()) return "inconsistent";
            var one = factory.getOWLObjectOneOf(individual);
            boolean yes = reasoner.isSatisfiable(factory.getOWLObjectIntersectionOf(one, type));
            boolean no = reasoner.isSatisfiable(factory.getOWLObjectIntersectionOf(one, factory.getOWLObjectComplementOf(type)));
            if (!yes && !no) throw new IllegalStateException("Neither hypothesis possible");
            return !yes ? "refuted" : !no ? "entailed" : "both_possible";
        } finally {
            reasoner.dispose();
        }
    }
}
